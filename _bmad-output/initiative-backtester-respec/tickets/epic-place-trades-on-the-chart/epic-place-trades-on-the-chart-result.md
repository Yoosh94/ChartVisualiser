---
status: built
interactive: false
review: medium
baseline_revision: 3c912f79163d415806ff5395b67252e1d6d377e6
---

# Result: Place trades on the chart

Integration branch: `claude/project-thread-lsbvyr`. Build order 3.1, 3.2, 3.3, 3.4, 3.7, 3.5, 3.8, 3.6, one at a time.

Baseline checks: 553 tests pass, `npx tsc -b` clean, lint has 13 known problems.

## Items

- 3.1 built: 2a6de5a, review fixes d66e5f3. [result](tickets/story-closed-trades-keep-later-prices-hidden-result.md). Opus 5.6 review: one medium and one low fixed; 570 tests pass.
- 3.2 built: 8981520, review fixes 5224399. [result](tickets/story-one-copy-of-every-trade-result.md). Opus 5.6 review: no data-loss path found, four low findings fixed; 588 tests pass.
- 3.3 built: 6416ad1, review fixes 629b905. [result](tickets/story-results-count-every-action-result.md). Opus 5.6 review: two high (conversion could reopen a closed trade; a drag during replay could lose a level), one medium, one low, all fixed; 613 tests pass.
- 3.4 built: 139ad12, review fixes a3a4b2d. [result](tickets/story-draw-a-trade-on-any-chart-result.md). Opus 5.6 review: one medium (stale dollar rate after New Year) and three low, all fixed; 665 tests pass, lint down to 12.
- 3.7 built: 5cf3274, review fixes b447616. [result](tickets/story-manage-a-trade-from-any-chart-result.md). Opus 5.6 review: one medium (levels off screen) and three smaller, all fixed; 683 tests pass, lint down to 11.
- 3.5 built: 70460f2, review fixes 67de2be. [result](tickets/story-hold-several-trades-at-once-result.md). Opus 5.6 review: one medium (a typed level lost) and three low, all fixed; 703 tests pass.
- 3.8 built: eb0c478, review fixes 577ffc5. [result](tickets/story-add-to-a-trade-and-take-partials-result.md). Opus 5.6 review: one medium (Potential Max RR too low for an added entry) and three low, all fixed; 728 tests pass.
- 3.6 built: 68a472e, review fixes 87d8a90. [result](tickets/story-write-notes-at-entry-and-exit-result.md). Opus 5.6 review: three medium and three low note-handling bugs, all fixed; 758 tests pass.

## Rulings
- Ruling (3.2): a trade only one browser holds, which the server never got, is removed from the browser and kept in the backup.
- Known limit (3.2): export is one string, so about 2,500 or more trades with screenshots fails with a message.

- Ruling: work goes on the thread's branch and reaches `main` through a pull request.
- Decision (3.4): lot sizes use common CFD contract sizes (user's choice); one table, easy to change. The story result files that call this an assumption were written before the answer was passed on.
- Note (3.4): profit in points now counts the size in lots, so it does not compare with earlier size-1 trades. R is unaffected.
- Separate, older behaviour (3.4): a draft disappears without a message when replay crosses midnight. Not changed.
- Ruling (3.7): each chart's automatic scale widens to show the levels of the draft, open trade or waiting order.
- Open (3.7): with a drawing tool on, the draft box still takes the pointer. For the final pass.
- Open (3.5): `currentDayTrades` is now read only by tests. For the final pass.

## Review

One fresh `claude-opus-5-6` reviewer per story (user request).

- 3.1: a target moved later still shows after going back. Carried into 3.3, which records target moves.

## Verification

Run in headless Chrome against the real app and server, with synthetic one-minute SPX500 prices and scratch data folders outside the repo.

### A. Upgrade from origin/main (3c912f7)

The old app made the data through its UI in two Chrome profiles: three backtests; closed trades (size 1 closed by three 0.3333 partials, a re-entry, a stop-out, a target exit); a waiting order, an open trade with a partial and a moved stop, a cancelled order, comments, tags, two playbooks, screenshots. The new code then ran on a copy, with the same profiles.

- Passed: a `before-converting-trades` backup identical to the old data was made first; 7 trades converted (the 2 deleted ones were left as they were); no second conversion or backup on restart.
- Passed: entries, exits, times, status, stops, targets, comments, tags, playbooks and screenshots were kept. Exit comments show as exit notes.
- Passed: two screenshot files were removed from the server copy to stand for profile-only ones. Each profile backed up, sent its own back byte for byte, then emptied its trade and screenshot tables.
- Passed: the converted open trade was closed in the new app with the expected R.
- Old screenshots stay hidden until replay is a day past the exit (E03-REQ-02).

Results that changed:

| Trade | Old | New | Why |
| --- | --- | --- | --- |
| Short 2 lots with re-entry | P&L 13.84, R 0.270 | P&L 11.86, R 0.119 | Exits now use the oldest entry's own price, not the average; 11.86 is what the fills add up to. The old R was multiplied by the size; the new R is not. |
| Short 2 lots | R 0.083 | R 0.042 | The old R was multiplied by the size. |
| Open long 3 lots | R -0.028 | R -0.0094 | The old R was multiplied by the size. |
| Size 1, three 0.3333 partials | P&L 0.96657, 0.0001 left open | P&L 0.96668, nothing open | The last exit takes all that was left. |
| Max RR: the four trades above | 0.392, 0.345, 0.063, 0.088 | 0.291, 0.230, 0.032, 0.128 | The old value scaled with the size left, or was stale (the last one). |

Stored Potential Max RR did not change. An open backtest works it out again up to the replay time, so it can show another value.

### B. New app, end to end (three charts)

Passed: a market and a pending trade drawn on different charts; entry, addition, stop-out and exit notes; stop and target dragged on two other charts; an addition with its own stop; a partial close; a stop on one entry only; skips that stopped at the fill, the target and the stop; P&L and R checked by hand; going back showed no later exit, addition, note or marker; reload left the trades unchanged; a second profile showed the same list, screenshots and drawings.

By design: Potential Max RR can be lower than Max RR when a stop was moved further away, because it stops at the stop the entry filled with.

### C. Carried-over items

- Fixed, test first: with a drawing tool on, the draft box and its levels no longer take the pointer. Charts also refused to draw while a draft was up; now only the click that places the draft comes first. Line and box drawn across a draft in the browser.
- Removed `currentDayTrades` and `showDayTrades`, which only tests read, with three tests of that list.
- 756 tests pass (758 - 3 + 1), `npx tsc -b` is clean, lint has the 11 known problems.

### NOT VERIFIED

- The user's own data, computer and browser.
- Export and import, Strategy Builder, AI analysis.
- Failure paths: server down, failed backup, failed screenshot save.
- Instruments other than SPX500 (forex and JPY lot money), and a daylight-saving change.
- In the browser: dragging draft levels, dragging an addition's own stop, cancelling an order in the new app, Ray, Fib and Measure during a draft.
