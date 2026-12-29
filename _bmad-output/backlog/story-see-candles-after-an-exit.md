---
id: 1
type: story
title: "Look at the next candles from the exit note pop-up"
context: []
after: []
refined: true
hitl: false
risk: medium
---

# Look at the next candles from the exit note pop-up

## Description

When a trade stops out or closes and the app asks for a note, the user can click to see what price did next. This tells them whether the stop-out was real, or whether the entry needed a deeper retracement before the move.

It is a look only. The replay time does not move.

Risk is medium: it shows prices past the replay time, which must not stay on screen or change any trade.

## Requirements

- **REQ-01 — Button:** WHILE the app asks for an exit note or a stop-out note, the pop-up shall offer a "Show next candles" button.
- **REQ-02 — Reveal:** WHEN the user clicks the button, the chart shall show 5 more candles of its timeframe past the replay time, finishing the unfinished candle first.
- **REQ-03 — More:** WHEN the user clicks again, the chart shall show 5 candles more.
- **REQ-04 — Levels:** WHILE later candles are shown, the chart shall show the entry, stop and target of the trade the note is about.
- **REQ-05 — Clearly a look:** WHILE later candles are shown, the app shall mark where the replay time is, so that the candles after it are told apart.
- **REQ-06 — Note kept:** The pop-up shall stay open, with the typed text, while the user looks.
- **REQ-07 — Pop-up out of the way:** The pop-up shall not stay over the new candles without a way to move or shrink it.
- **REQ-08 — Several charts:** WHEN more than one chart is open, every chart shall show the candles up to the same time, counted in the first chart's timeframe.
- **REQ-09 — Hidden again:** WHEN the pop-up is saved or closed, the charts shall return to the replay time.
- **REQ-10 — Nothing changes:** Looking shall not move the replay time, fill an order, hit a stop or target, or change any trade, result, Max RR or screenshot.
- **REQ-11 — No more prices:** IF there are no later prices, THEN the button shall be disabled.
- **REQ-12 — Phone:** The button shall work in the phone layout, with the candles visible while the note is open.

## Invariants & Boundaries

- Must not change: entry and addition note pop-ups; saved data; what Next does.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Stop out; close by hand; enter a trade | Button on the first two, not on the entry note | Automated test |
| REQ-02, 03 | 15m chart, stop hit mid-candle, click twice | That candle finishes, then 10 candles in all | Automated test; live app |
| REQ-04, 05 | Click the button | Trade levels and the replay mark are visible | Live app |
| REQ-06, 07 | Type, then look | Text is still there and the candles can be seen | Live app |
| REQ-08 | 5m and 1h charts | Both end at the same time | Live app |
| REQ-09, 10 | Look past the target, save the note, press Next | Replay continues from the exit; trades and results are unchanged | Automated test |
| REQ-11 | Exit on the last candle of the data | Button disabled | Automated test |
| REQ-12 | 390x844 and 844x390 | Button, note and new candles usable | Automated browser check |

Verify: with a scratch data folder, get stopped out, click "Show next candles" twice, save the note and press Next; replay carries on from the stop-out.

## Notes

- Source: Ayush, 2026-12-29.
- Assumption: each click shows 5 candles.
- Assumption: it covers the exit and stop-out notes, including a trade closed by hand.
- Decision (2026-12-29): after looking, replay carries on from the exit and the extra candles hide again.
- Decision (2026-12-29): Ayush approved the story and asked for it to be built. It is built on main; the phone layout is fitted in when "Replay and trade on a phone" is merged.
