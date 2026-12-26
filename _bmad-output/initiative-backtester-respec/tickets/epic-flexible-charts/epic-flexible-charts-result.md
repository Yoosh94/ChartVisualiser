---
status: built
interactive: false
review: medium
review_model: opus
baseline_revision: 8f1a9f08b5a5173e39724b7d2af5744944551c38
---
# Flexible charts (E04) build

Branch: claude/project-thread-o3olag (starts from the story approval commit).

## Items
- Story 4.1, built: [result](tickets/story-drag-the-lines-between-charts-to-size-them-result.md)
- Story 4.2, built: [result](tickets/story-charts-open-as-they-were-left-result.md)

## Review
One Opus review per story. 4.1: two findings, both fixed (50393ed). 4.2: one finding, fixed (0c8ea8b). Each story was reviewed once; the fixes were not reviewed again.

## Verification & AC Proof
Final state: `npm test` 62 files, 814 tests pass; `npx tsc -b` passes; lint shows the 11 earlier problems.

| Requirement | Proof |
| --- | --- |
| E04-REQ-01 to 07, 10 to 12 | Story 4.1 result file |
| E04-REQ-08, 09 | Story 4.2 result file |
| Done when: three charts at different sizes, including a small daily chart | Live, both result files |
| Done when / INV-3: same replay time on all three | Story 4.1 result file, live |
| Done when: trades placed and changed after resizing | Story 4.1 result file, live on the smallest chart |
| INV-2, INV-7 | Result files |
| Final state, live | Three charts reopen with the same sizes and timeframes after a reload; no console errors (headless Chromium) |
| OKR-2 (the user's own judgement) | NOT VERIFIED |
| Real mouse in the user's Chrome | NOT VERIFIED |
