---
title: "Backtester respec"
template: prd
version: 1.6.0
status: final
created: "2026-12-24"
updated: "2026-12-26"
sources:
  - AGENTS.md
  - user's account of their last backtest session (chat, 2026-12-24)
  - https://www.bls.gov/schedule/2024/home.htm
  - https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm
  - backtester/src (App.tsx, useStore.ts, ChartContainer.tsx, TradePanel.tsx, timezone.ts)
---

# Backtester respec

## Table of Contents

- [Problem and users](#problem-and-users)
- [Journeys](#journeys)
- [Scope and non-goals](#scope-and-non-goals)
- [OKRs](#okrs)
- [Invariants](#invariants)
- [Shared nouns and seams](#shared-nouns-and-seams)
- [Capabilities Matrix](#capabilities-matrix)
- [Epic map](#epic-map)
- [Deferred decisions and risks](#deferred-decisions-and-risks)
- [Assumptions](#assumptions)

## Problem and users

The user backtests by hand to learn a strategy and to decide whether it is worth trading. They may replay three years of data, then ask which combinations of conditions make their A+, B and C trades. There is no fixed "end of session" review. In the last session they replayed gold (XAUUSD) day by day to practise Raja Banks' strategy, with a 30-minute and a 15-minute chart side by side.

What got in the way, in their account:

- **Times:** they could not be confident what time a candle was. They suspected the data was in UTC, found the time zone setting unintuitive, and did not know whether it handled daylight saving.
- **Watching a candle form:** they want to press Next and see the next minute change the open 30-minute or 15-minute candle.
- **Skipping:** they want to jump easily to a time in the selected time zone, including on the next day.
- **Placing a trade:** "really terrible". They want it to work like TradingView's tool.
- **Notes:** they want to record weekly bias and other notes easily on each trade, at entry.
- **Tags:** picking tags by hand is of little use, but tags are how they refine a strategy. They want AI to read the note and create the tags.
- **Charts:** they want up to three charts, each resizable to any size, for example a small daily chart for higher-timeframe context.

What the code does today (read, not tested in the running app):

| Need | Today |
|---|---|
| Daylight saving | Handled, using one offset for the whole chart, taken from the day being viewed. After a clock change, earlier days on the same chart show one hour out. |
| Time zone | Defaults to Tokyo. The setting is a small `TZ` list in the toolbar. |
| Minute stepping | Present. The step buttons start on `1m`, and higher-timeframe candles are rebuilt from the revealed minutes. |
| Skip to a time | Present for the current day. The next day is reachable only at the last time used. A time already passed does nothing and shows no message. |
| Placing a trade | Click the entry, then the stop, then confirm in a side panel. The target is set from a default ratio. Stop and target lines can be dragged only after the trade is placed. One trade can be open at a time. In split view, trades can be placed only on the top right chart. |
| Three charts | Present, as one side split top and bottom. The dividers between charts cannot be dragged. |
| Finding the best combination | The Strategy Builder shows results for tags the user picks, and a breakdown per single tag. It does not rank combinations. |
| AI | One panel that analyses the current setup. Nothing reads trade notes. |
| Notes | One comment box, on the last step of placing a trade, below the tag pickers. |

## Journeys

**UJ-1 — Replay and trade.** The user starts a backtest, or opens one and carries on from the minute they left (E02). They have up to three charts open (E04). They skip to a time, or step one minute at a time and watch the candle form (E01). They place a trade on the chart, choose its playbook, and write entry notes (E03). The trade closes and they write exit notes (E03). AI tags the trade (E05). They carry on replaying.

**UJ-2 — Work out what to trade.** After many trades, possibly years of data, the user picks one backtest, or a playbook in one backtest or across all of them. They narrow it by entry tag, session and news, and compare results (E06, E07). They decide which combinations are A+ and how much to risk.

## Scope and non-goals

- In: AI-generated tags from trade notes replace the hand-picked tag buttons (user decision, 2026-12-24; replaces the earlier "remove tags").
- In: minute-by-minute stepping stays. The user confirmed it works and wants it kept.
- In: named backtests, each with its own instrument, trades and place in the replay.
- In: every trade has a playbook, chosen by the user when placing it. A backtest has none of its own (user decision, 2026-12-26; replaces one playbook per backtest).
- In: up to three charts, each resizable.
- In: a trade placement tool on the chart, modelled on TradingView's. In split view it works on every chart, for entries and exits.
- In: Asia, London and New York sessions shown on the chart, each switched on or off.
- Stays: playbooks and trade screenshots.
- Dropped: AI setup analysis, Tokyo session filter, opening gaps, CFD reference chart, weekly levels, and anything else specific to Japan.
- Stays: Japan 225 as an instrument (user decision, 2026-12-24).
- In: US high-impact news, looked up by the app. News from other countries is out.
- Stays: auto-play and saved skip times.
- Changes: drawing tools stay and are improved. EMAs move into an indicators menu that switches each one on or off, as in TradingView.
- Not now: risk percentage per trade and account growth. The user judges risk from the results instead.
- In: commission, set for each backtest. Spread is not subtracted.
- Not now: Monte Carlo simulation (see OQ-2). Sharpe ratio is out: it compares steady returns over time, not trade setups.
- The default time zone is Sydney, where the user lives (user decision, 2026-12-24).
- Never: the app does not define, grade or label A+ setups. The user does that from the results.

## OKRs

What success is, in the user's words: "I am confident in taking whatever trade and knowing how much I can risk."

The measures below were proposed by the PM (see Assumptions).

| ID | Measure | It worked when |
|---|---|---|
| OKR-1 | Times are trusted | Candle times match a trusted chart on days either side of a clock change |
| OKR-2 | Recording a trade is easy | The user places a trade and writes its notes without leaving the chart |
| OKR-3 | Risk is an informed choice | For any setup, the user can see its past results before deciding what to risk |

## Invariants

- **INV-1 — UTC storage:** The app shall store every time in UTC.
- **INV-2 — One chart time zone:** The app shall show every time on screen in the selected time zone.
- **INV-3 — No future candles:** The app shall not show price data later than the replay time.
- **INV-4 — Shared data:** The app shall save backtests, trades, notes and tags through the local server, so both Chrome profiles see them.
- **INV-5 — Tagging never blocks a trade:** IF AI tagging fails, THEN the app shall keep the trade and its notes, and tag the trade later.
- **INV-6 — The user judges:** The app shall not label a trade or combination as A+, B or C.
- **INV-7 — Always working:** The app shall stay usable after every change.
- **INV-8 — No hindsight in entry tags:** The app shall create entry tags without giving the AI the exit note or the trade result.

## Shared nouns and seams

| Noun | What it is | Record held by |
|---|---|---|
| Backtest | A named run on one instrument, with its own trades and replay position. Its trades can use different playbooks | Local server |
| Trade | One position in one backtest, from entry to close, using one playbook | Local server |
| Entry note, exit note | The user's words at entry and at exit | The trade |
| Entry tag | A short label AI creates from the entry note only | Local server |
| Exit tag | A short label AI creates from the exit note, such as a feeling or a mistake | Local server |
| Playbook | A named strategy. Every trade belongs to one | Local server |
| Session | Asia, London or New York, worked out from the time | Calculated |
| News event | One US high-impact release, with its time | To be decided (OQ-1) |
| Combination | A playbook plus chosen entry tags, session and news | Calculated |

| Outside the app | What crosses |
|---|---|
| AI provider | Trade notes and existing tags go out. Tags come back. |
| News source | US high-impact release times come in. |
| Dukascopy | One-minute prices come in, as today. |

## Capabilities Matrix

| ID | Capability | Owning Epics | OKRs Moved |
|---|---|---|---|
| CAP-1 | Correct times, skipping and sessions | E01 | OKR-1 |
| CAP-2 | Place and annotate trades | E03 | OKR-2 |
| CAP-3 | Flexible chart layout | E04 | OKR-2 |
| CAP-4 | Automatic tags | E05 | OKR-3 |
| CAP-5 | Compare combinations | E06 | OKR-3 |
| CAP-6 | US news on trades | E07 | OKR-3 |
| CAP-7 | Drawing tools and indicators | E08 | OKR-2 |
| CAP-8 | Start, resume and switch backtests | E02 | OKR-2, OKR-3 |

## Epic map

The user agreed this split. Backtests (E02) were added on 2026-12-25, ahead of trade placement, because every trade belongs to a backtest. The user has not confirmed the place of E08 in the order. E01 comes first, because a wrong time undermines every trade recorded after it.

### E01: Trustworthy times

Every candle shows the right time in the selected zone, across clock changes. The user can skip to any time on this day or the next. The chart can show where the Asia, London and New York sessions open and close. The Japan-specific features and weekly levels are removed here.

Saved for this epic:
- Each session can be switched on or off, and is correct whichever time zone is selected.
- The whole chart uses one time zone. Session opens and closes are marked in that zone.

### E02: Backtests

The user starts a named backtest, leaves it, and comes back to the same minute with its open trades still there. They can switch between backtests, and each keeps its own trades and place.

Saved for this epic:
- Starting a backtest asks for a name, instrument, start date, and commission in US dollars per lot. The amount covers the round trip (open and close). The user believes their broker charges $7 per lot round trip for gold.
- Drawings are filtered by backtest. The user can choose to show all drawings for the instrument. Today, drawings are saved per instrument.
- One instrument per backtest. To trade another instrument, the user starts a new backtest.
- The playbook belongs to the trade, not the backtest. The user must choose one for every trade, so one backtest can hold trades of several playbooks. The user can change a trade's playbook later (user decisions, 2026-12-26).
- No starting balance: "it doesn't really add anything."
- The word "session" is kept for Asia, London and New York.
- Today the app does not save the replay position. Each start opens on the latest date in the data.

### E03: Place trades on the chart

The user draws, drags and confirms a trade on any open chart, and is asked for notes at entry and at exit.

Saved for this epic:
- "If you look at how TradingView does it, I'd love to use a TradingView tool."
- "If we have a split screen, I need to be able to select each screen to be able to enter an entry or exit and not only one screen."
- An open trade shows on every chart. The user can move its stop and target from any of them, for example from a higher-timeframe chart.
- Weekly bias is written fresh on each trade, not set once a week.
- A pop-up asks for entry notes when the user is actually in the trade, and for exit notes when the exit is hit. A waiting order does not ask for notes, because it may never fill and be cancelled.
- When the user skips ahead, replay stops where a trade hits its stop or its target.
- The user can move the stop, close part of a trade, add to a trade, or leave it alone. Which of these they use depends on the strategy.
- More than one trade can be open at once in the same backtest.
- The user must choose a playbook for every trade. E02 adds this to today's way of placing a trade, and the new chart tool keeps it.
- The exit notes can cover emotions and feelings.
- The entry pop-up is a blank box with a short reminder list the user chooses, such as bias, supply or demand, and timeframe. The user can ignore the list.

### E04: Flexible charts

Up to three charts, each resized freely.

Saved for this epic:
- "Sometimes I like to have the daily in a small box just so I can see where I am in the higher time frame."

### E05: Notes become tags

After each trade, AI tags the trade automatically: entry tags from the entry note, and exit tags from the exit note. The AI setup analysis is removed here.

Saved for this epic:
- A note saying "traded a 15-minute breakdown into a 30-minute supply area" should get a tag such as "supply" or "30 minutes supply".
- Tagging happens after every trade, so the tags are already there when the user looks at a strategy. It is not a bulk analysis on demand.
- AI reuses existing tags as often as possible.
- The user can create, view, edit and delete tags.

### E06: Compare what works

The user starts from a base strategy, narrows it by entry tags, and compares the results of each combination. The user decides which are A+ and how much to risk on them.

Saved for this epic:
- The user judges A+ by a high win rate together with a high risk-to-reward, and would risk a higher percentage on those trades. They do not know their A+ setups yet; finding them is the point of the app.
- Example base strategy: breakouts and breakdowns. Example questions: is the entry in Asia, London or New York? Is it at a supply level? At a demand level? Is there high-impact news today or this week?
- For each combination, show: win rate, risk-to-reward, longest losing streak, longest winning streak, number of trades, average R per trade, and largest drawdown in R.
- Results are shown after commission. Working this out in R needs the lot size of each instrument, and a conversion to US dollars where the pair is not priced in them.

### E07: US news on trades

The app knows when US high-impact news came out, and records which trades had it that day or that week. It can be added after trades exist, because trades are matched to news by time.

### E08: Better chart tools

The user switches indicators on and off from one menu, and draws on the chart with improved tools. The existing drawing tools (box, line, ray, fib, pip measure) are kept.

Saved for this epic:
- "I would like to move the EMAs to an indicators toggle, just like in TradingView."
- Drawing tools: "let's see if we can improve on them in some sort of shape or form."

## Deferred decisions and risks

| ID | Question | Settled by |
|---|---|---|
| OQ-1 | **News source.** Forex Factory is the user's reference, but its notices page refused an automated read, so its terms are unknown. The US Bureau of Labor Statistics publishes past release dates and times (2024 checked). The Federal Reserve page lists meeting dates from 2021, without times. Coverage back to 2020 is not confirmed. | E07 |
| OQ-2 | **Monte Carlo.** Reordering past trades many times shows how bad a losing run could get. Is it worth adding to E06? | User, once E06 is in use |
| OQ-3 | **Session hours.** Which opening and closing hours define Asia, London and New York? | E01 |
| OQ-4 | **Zone tags on drawn boxes.** Boxes can carry tags that pass to a trade today. Keep this beside AI tags? | E05 |
| OQ-6 | **Drawing improvements.** What is wrong with the drawing tools today? | User, before E08 starts |

Risks:

- **Missing notes.** A trade at supply counts as "not at supply" when the note does not say so. The reminder list in E03 reduces this.
- **Small samples.** A setup that appears once a month gives about 36 trades in three years. Every result shows its number of trades, so the user can judge how far to trust it.
- **Lucky combinations.** Comparing many combinations will turn up some that look good by chance. Checking a setup on a different period helps.
- **Tag drift.** AI could create near-duplicates such as "supply" and "supply zone", which splits the results. E05 reuses existing tags.

## Assumptions

The user has not explicitly confirmed these:

- The three measures under OKRs (OKR-1, OKR-2, OKR-3).
- No future candles (INV-3), which any replay needs.
