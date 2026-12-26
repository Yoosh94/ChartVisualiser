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

## Rulings

- Ruling: work goes on the thread's branch and reaches `main` through a pull request.

## Review

One fresh `claude-opus-5-6` reviewer per story (user request).

- 3.1: a target moved later still shows after going back. Carried into 3.3, which records target moves.
