---
title: "Choose a playbook for every trade"
ticket: 5
status: built
interactive: false
review: "none"
baseline_revision: "951b4e640c7c839bb52011a971f4b7dc318b5927"
---

# Choose a playbook for every trade: result

Paths are relative to `backtester/`. "Test" is `src/store/tradePlaybooks.test.tsx`. "Live" is a scripted run of `npm start` on scratch data, ports and made-up gold prices, with separate headless browser contexts as the two Chrome profiles.

| ID | Implementation | Proof | Observed result |
| --- | --- | --- | --- |
| E02-REQ-13, 16, 37 | `BacktestList.tsx`, `backtestForm.ts` | `backtests.test.tsx`; live | The form and list have no playbook |
| E02-REQ-22 | `editTradeById` | `backtests.test.tsx` | Instrument and backtest cannot be changed |
| E02-REQ-27, 54 | `TradePanel.tsx`, `confirmPlacement` | Test; live | Two trades in one backtest keep their own playbooks in both profiles |
| E02-REQ-55 | `playbookProblem` in `playbookStore.ts` | Test; live | Market and waiting orders are not placed, and the panel says why. What was typed stays |
| E02-REQ-56 | No saved record is converted | Test; live | An earlier backtest opens and its open trade shows its playbook. The next trade asks |
| E02-REQ-57 | `importExport.ts` | Test | Each trade keeps its own playbook, also from an earlier file |
| E02-REQ-58 | `PlaybookSelect.tsx`, `editTradeById` | Test; live | Waiting, open and closed trades move, and only the playbook changes |
| E02-REQ-39 | `playbookInUse`, `loadAllTrades` in `tradeCache.ts` | Test | Goes by the server's trades and any not yet saved. Refused when the server cannot say |
| INV-7 | No server change | - | No restart of the server is needed |

Checks: `npx vitest run` 552 of 553 passed; the one failure was a test that relied on a backtest holding a playbook, and its file passed (33 of 33) after the fix. `npx tsc -b` clean. `npx eslint .` 13 problems, the same as before.

## Rulings

- An open or waiting trade's playbook changes in the trade panel at once. A closed one changes through Edit Trade in the trade list, with Save.
- The playbook list sits above the Confirm button, with nothing chosen in advance.
- A `playbookUid` left on an earlier backtest is ignored and not removed.

## Gaps

- Live prices and the user's own records were not used.
- The story had no separate review.
