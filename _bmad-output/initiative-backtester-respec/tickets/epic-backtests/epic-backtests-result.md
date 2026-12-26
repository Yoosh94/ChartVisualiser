---
title: "Backtests"
status: built
interactive: false
review: "medium"
baseline_revision: "7228a1ad38625350d1134d31663f428d76604c39"
---

# Backtests: result

- **Integration branch:** `epic-backtests`. Story 1 was built earlier (`e375830`), and two older bugs were fixed in `7228a1a`.
- **Order:** 2.2, then 2.3, then 2.4. Each needs the one before it, so they run one at a time.

| Story | Status | Commit |
| --- | --- | --- |
| 2.1 Saves you can trust | built | e375830 |
| 2.2 Start a backtest and pick it up later | built | ec77436 |
| 2.3 Each backtest keeps its own drawings | built | e910d91 |
| 2.4 Keep the list tidy | built | 1a0b25d |
| Review fixes | done | c65823b |
| 2.5 Choose a playbook for every trade, added later | built | see its result file |

## Verification & AC Proof

Each story's result file has one row per requirement. This table covers the epic on the final code (`c65823b`). Live checks ran `npm start` on scratch data with real gold prices.

| ID | Where proven | Observed result |
| --- | --- | --- |
| E02-REQ-01 to E02-REQ-12, E02-REQ-41 | `story-saves-you-can-trust-result.md` | Proven there; its tests still pass |
| E02-REQ-13 to E02-REQ-27, E02-REQ-39, E02-REQ-40, E02-REQ-42, E02-REQ-48, E02-REQ-50, E02-REQ-52, E02-REQ-53 | `story-start-a-backtest-and-pick-it-up-later-result.md` | Live: two profiles 28 of 28 checks; a start on a Tuesday and a close at midnight, 15 of 15 |
| E02-REQ-28, E02-REQ-30 to E02-REQ-35, E02-REQ-44, E02-REQ-45, E02-REQ-49, E02-REQ-51 | `story-each-backtest-keeps-its-own-drawings-result.md` | Live: 30 of 30 checks |
| E02-REQ-36 to E02-REQ-38, E02-REQ-46, E02-REQ-47 | `story-keep-the-list-tidy-result.md` | Live: 36 of 36 and 13 of 13 checks |
| INV-1, INV-2, INV-3 | Stories 2 and 3 | UTC in saved records, chosen zone on screen, no candle or drawing past the replay time |
| INV-4 | All stories | Both profiles read one server copy; outdated saves are refused |
| INV-7 | `old-final.mjs`, live | New app on the server from before this epic: it asks for a restart and changes nothing. After the restart it backs up, removes old trades and drawings, and keeps the EMA |
| OKR-2, OKR-3 | - | NOT VERIFIED: the user has to use it |

Done when:

| Item | Result |
| --- | --- |
| Start with name, instrument, playbook, start date, commission | Live, passed |
| Opens in the other profile at the same minute with the same trades and drawings | Live, passed |
| Two backtests each keep their own trades and place | Live, passed |
| Only the open backtest's drawings, none that replay has not reached | Live, passed |
| Server stopped shows an error; an outdated save is refused | Automated and live, passed |
| One command starts both; daily backup outside the repo | Live, passed |

Checks on `c65823b`: 525 tests passed, `tsc -b` clean, eslint 13 problems (the baseline).

## Review

One medium review by three independent reviewers (server and data removal, saving, screens). Nine defects, plus one from the live check; all ten are fixed in `c65823b`, each with a test that failed first. The largest: a backtest saved at exactly midnight opened on the day before, and an already saved trade could be sent again over the other profile's change.

## Open points

- **One unexplained stall.** In one of about ten runs of the auto-play check, the browser sent no save for over 2 seconds, twice. The save went out when the tab closed, and the stored trade and replay time were the same as in the unbroken run. It did not return in six recorded runs, two with the same other scripts running. The server was measured under load: slowest save 0.1 s, no outdated read in 1,526.
- **Older, fixed afterwards at the user's request:** an order placed before the day's first candle filled at once at the clicked price. It now waits for its price, measured against the last price shown, also when that was on the day before.
- Removal of old trades and drawings has only run on scratch data.
- Every delete of a backtest makes a full backup, and backups are never removed.
- A last save over 64 KB may be lost if the tab closes at once. Importing or deleting several thousand trades may pass the 15 s limit.
