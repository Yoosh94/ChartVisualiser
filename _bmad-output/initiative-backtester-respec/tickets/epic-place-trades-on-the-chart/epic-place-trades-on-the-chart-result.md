---
status: in-progress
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
- Ruling (3.4): lot sizes use common CFD contract sizes while the user has not answered; one table, easy to change.
- Note (3.4): profit in points now counts the size in lots, so it does not compare with earlier size-1 trades. R is unaffected.
- Separate, older behaviour (3.4): a draft disappears without a message when replay crosses midnight. Not changed.
- Ruling (3.7): each chart's automatic scale widens to show the levels of the draft, open trade or waiting order.
- Open (3.7): with a drawing tool on, the draft box still takes the pointer. For the final pass.
- Open (3.5): `currentDayTrades` is now read only by tests. For the final pass.

## Review

One fresh `claude-opus-5-6` reviewer per story (user request).

- 3.1: a target moved later still shows after going back. Carried into 3.3, which records target moves.
