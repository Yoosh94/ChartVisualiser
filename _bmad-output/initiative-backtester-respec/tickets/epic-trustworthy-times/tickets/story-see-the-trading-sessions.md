---
id: 4
type: story
title: "See the trading sessions"
parent: epic-trustworthy-times
covers: [E01-REQ-25, E01-REQ-26, E01-REQ-27, E01-REQ-28, E01-REQ-29, E01-REQ-33]
okrs: [OKR-1]
invariants: [INV-1, INV-2, INV-3, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [1, 3]
refined: true
hitl: false
risk: low
---

# See the trading sessions

## Description

The chart marks when the Asia, London and New York sessions open and close, and the user switches each one on or off.

- **Hours:** each session has its own local hours and follows that city's clock changes, so the marks move on the chart when the clocks change.
- **One definition:** session tags on drawings use the same hours. Today they use fixed UTC hours, which are wrong for part of the year.

## Requirements

- **E01-REQ-25 — Session marks:** WHILE a session is switched on, the app shall mark its open and close, once replay reaches each, on every intraday chart up to 1 hour at the correct time in the selected time zone.
- **E01-REQ-26 — Session hours:** The app shall use these local hours, adjusted for daylight saving: Asia 08:00–16:00 Sydney time, London 08:00–16:30 London time, New York 09:30–16:00 New York time.
- **E01-REQ-27 — Session switches:** WHEN the user switches one session on or off, the app shall leave the other two unchanged.
- **E01-REQ-28 — Closed days:** IF an instrument has no prices during a session, THEN the app shall not mark that session.
- **E01-REQ-29 — One definition:** WHEN the app adds a session tag to a drawing, the app shall use the hours in E01-REQ-26.
- **E01-REQ-33 — Late open:** IF an instrument has no price at a session's open, THEN the app shall mark the open on the session's first candle.

## Invariants & Boundaries

- Binding invariants: `INV-1` (UTC storage), `INV-2` (One chart time zone), `INV-3` (No future candles), `INV-7` (Always working)
- Must not change: AM and PM tags on drawings.
- Must not change: Prices and candles shown on the chart.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-25 | Gold, 15-minute chart, Sydney time, 1 November 2024 | New York is marked open at 00:30 and closed at 07:00. London is marked open at 19:00. | Automated test and live app |
| E01-REQ-25 | Daily chart | No session marks | Live app |
| E01-REQ-26 | New York open on 1 and 5 November 2024, Sydney time | 00:30, then 01:30 | Automated test |
| E01-REQ-26 | Asia open on 4 and 7 October 2024, Sydney time | 08:00 on both days | Automated test |
| E01-REQ-27 | All three on, switch London off | Asia and New York marks stay | Live app |
| E01-REQ-33 | Asia on 7 October 2024, Sydney time | Gold is marked open at 09:00 and EURUSD at 08:03 on a 1-minute chart | Automated test |
| E01-REQ-25 | Replay at 18:00 Sydney time on 1 November 2024 | London is not marked yet | Automated test |
| E01-REQ-28 | Gold, the sessions dated 25 December 2024 in Sydney, London and New York | None of the three is marked | Automated test |
| E01-REQ-29 | Boxes drawn on a January day at 07:30, 14:00 and 16:15 London time | 07:30 gets neither London nor New York. 14:00 gets London only. 16:15 gets both. | Automated test |

Verify: In Sydney time, the New York open is marked at 00:30 on 1 November 2024 and at 01:30 on 5 November 2024, and switching London off leaves the other two.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-trustworthy-times/epic-trustworthy-times.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-7, AD-10)

## Notes

- Decision: 2026-12-25, marks appear on charts up to 1 hour (user).
- Assumption: a mark appears only once replay reaches it, so it never reveals whether prices follow.
