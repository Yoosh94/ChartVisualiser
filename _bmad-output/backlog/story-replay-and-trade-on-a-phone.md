---
id: 2
type: story
title: "Replay and trade on a phone"
context: []
after: [1]
refined: true
hitl: true
risk: medium
---

# Replay and trade on a phone

## Description

On a phone-sized screen the app shows one chart and the controls needed to replay and trade. Layout: one chart, then the Next step buttons, Back and Next, then trade entry or exit, all below the chart.

Ayush's priorities: see one chart, choose the timeframe, choose how much Next loads, press Next, enter and exit trades.

Risk is medium: it adds touch input to trade entry.

## Requirements

- **REQ-01 — One chart:** WHILE the screen is under 768 px wide, or under 500 px high on a touch screen, the app shall show one chart filling the space left by the controls.
- **REQ-02 — Always shown:** The phone layout shall show without scrolling: timeframe, the step Next moves by (1m to 4h), Back, Next, replay time, and trade entry or exit.
- **REQ-03 — Enter a trade:** The user shall be able to place a market or waiting trade by touch, setting entry, stop, target and R.
- **REQ-04 — Manage a trade:** The user shall be able to move the stop and target, add to the trade, close part, close all and cancel a waiting order by touch.
- **REQ-05 — Notes:** WHEN the app asks for a note, the pop-up and its buttons shall stay on screen with the keyboard open.
- **REQ-06 — Everything else:** The phone layout shall reach the other controls and screens from one menu.
- **REQ-07 — Split view kept:** The phone layout shall leave the saved multi-chart layout of the computer as it was.
- **REQ-08 — Home Wi-Fi:** WHEN the app is started with `npm start`, a phone on the same network shall be able to open it, with no password, and do everything above.
- **REQ-09 — Step apart from timeframe:** The step Next moves by shall be chosen separately from the chart timeframe.

## Invariants & Boundaries

- Must not change: the computer layout from story 1; trade rules; saved data.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, 02 | 390x844 and 844x390 | One chart and every listed control in view | Automated browser check; screenshots |
| REQ-03, 04 | Emulated touch phone | A trade is placed, changed, partly closed and closed | Automated browser check |
| REQ-05 | Stop out on a phone | Note can be typed and saved | Ayush, on a real phone |
| REQ-06 | Open the menu | Each other screen opens and can be closed | Live app |
| REQ-07 | Use phone layout, return to computer | Same chart layout | Live app |

Verify: on a phone, choose 5m, set Next to 15m, press Next, buy at market, move the stop, close the trade.

## Notes

- Decision (2026-12-29): Ayush asked for this story to be built.
- Decision (2026-12-29): Next's step is chosen apart from the chart timeframe (on 15m, Next can move 1 minute).
- Decision (2026-12-29): Ayush chose home Wi-Fi with no password, for now.
- Decision (2027-01-01): Wi-Fi and phone access removed. REQ-08 no longer applies: the app and server answer this computer only. The small-screen layout stays.
