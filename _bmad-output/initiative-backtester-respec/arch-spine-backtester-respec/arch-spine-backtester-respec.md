---
title: "Backtester respec"
template: arch-spine
version: 1.1.0
status: final
created: "2026-12-25"
updated: "2026-12-26"
sources:
  - ../initiative-backtester-respec.md
  - ../prd-backtester-respec/prd-backtester-respec.md
  - AGENTS.md
  - backtester/src (useStore.ts, ChartContainer.tsx, database.ts, sync, time and replay helpers)
  - backtester/server/index.mjs
---

# Backtester respec

## Table of Contents

- [Context and inherited invariants](#context-and-inherited-invariants)
- [Coupling radar](#coupling-radar)
- [Design paradigm and boundaries](#design-paradigm-and-boundaries)
- [AI and probabilistic boundaries](#ai-and-probabilistic-boundaries)
- [Invariants and decisions](#invariants-and-decisions)
- [Consistency conventions](#consistency-conventions)
- [Stack](#stack)
- [Structural seed and operations](#structural-seed-and-operations)
- [Contract index](#contract-index)
- [Capability map](#capability-map)
- [Explicitly deferred decisions](#explicitly-deferred-decisions)

## Context and inherited invariants

Driving documents: [initiative ticket](../initiative-backtester-respec.md) and [PRD](../prd-backtester-respec/prd-backtester-respec.md). There is no parent architecture. The PRD's three OKRs have no numeric bounds.

What the code does today (read 2026-12-25, not run):

| Area | Today |
|---|---|
| Saved records | Each browser keeps its own copy in IndexedDB. Trades, playbooks and tag definitions sync two ways with the server, newest wins, with deletion markers. |
| Failed saves | `serverSave` returns `false` when the server is down. The trade actions in the store ignore that result. |
| Partial closes and re-entries | Written to IndexedDB. The store does not send them to the server at that point, unless the partial closes the trade. |
| Replay position | A count of revealed candles within one day. It is not saved. |
| Skipping | All candles up to the target are shown first. Trades are checked afterwards. |
| Open trades | The store holds one `activeTrade`. |
| Time on the chart | Candles and drawings are shifted by one offset for the whole chart. |
| 4-hour and daily candles | Cut at fixed UTC boundaries, so a daily candle starts at 00:00 UTC. |

## Coupling radar

| Signal | Epics | Settled in |
|---|---|---|
| Every trade, drawing and replay position belongs to one backtest | E02, E03, E08 | AD-1, AD-3 |
| A trade shows, and can be changed, on every chart | E03, E04 | AD-3, AD-5 |
| Results are read by several screens | E03, E05, E06, E07 | AD-5 |
| Sessions, news and trades are matched by time | E01, E06, E07 | AD-7 |
| Notes feed tags, and tags feed comparisons | E03, E05, E06 | AD-8 |

## Design paradigm and boundaries

The app stays one local web app with one local server. Trading rules live in plain TypeScript modules that do not import React, the store or the chart library.

```mermaid
flowchart TD
  UI[Screens and charts] --> ST[Store: state on screen]
  ST --> D[Domain modules: replay, trades, time, candles, results]
  ST --> API[Server client]
  API --> S[Local server]
  S --> F[(Record files)]
  S --> AI[AI provider]
  ST --> P[Price files, read only]
```

| Part | Owns |
|---|---|
| Replay module | Replay time, stepping, skipping, going back |
| Trade module | Trade actions, order checks, status, R and profit |
| Time module | Time zone conversion, sessions, trading-day start |
| Candle module | Building larger candles from one-minute candles |
| Results module | Statistics for a combination |
| Server | Saved records, tagging, backups |
| Charts | Drawing what they are given, and reporting clicks and drags |

Charts hold no trading rules. The app needs no login, because it runs on the user's own computer. No telemetry is added: OKR-1 is checked by comparing candles with TradingView, and OKR-2 and OKR-3 by asking the user.

## AI and probabilistic boundaries

- AI does one job: it turns a note into tags. Code does everything else, including prices, results and saving.
- The server accepts only a list of tag names from the AI. It rejects any other reply and marks the trade as not yet tagged.
- A note is data. The tagging call has no tools and cannot change any other record.
- With no AI key, or when the provider is down, the trade stays untagged and the user can add tags by hand.
- Each note gets at most three attempts before it waits for the user to retry. This limit is the architect's default.
- The model name comes from server settings, not from code.
- E05 sets the tagging quality check and a daily spending limit before it ships.

## Invariants and decisions

### AD-1 — The server holds the only saved copy

- **Binds:** all
- **Prevents:** Two epics saving records in different places, and Chrome profiles that disagree.
- **Rule:** The local server owns every saved backtest, trade, note, tag, playbook, drawing and trade screenshot. Display preferences, such as panel sizes, may stay in the browser. The browser holds records in memory only. The app shows an error when a save fails, and never reports a failed save as saved. Record types move off IndexedDB one at a time. While a type is moving, it has one owner. No epic adds a new IndexedDB table or a new two-way sync.
- **Why:** The user chose this on 2026-12-25 and accepts that the server must be running to record trades.

### AD-2 — A stale save is refused

- **Binds:** all
- **Prevents:** One Chrome profile silently overwriting newer work from the other.
- **Rule:** Each saved record carries a revision number. The server refuses a save made from an older revision, and the app tells the user to reload. This is the architect's default, because the user did not say whether both profiles are ever open on the same backtest.

### AD-3 — One replay time per backtest

- **Binds:** E01, E02, E03, E04, E08
- **Prevents:** Charts, order fills and indicators disagreeing about which candles are visible.
- **Rule:** Each backtest saves one replay time in UTC: the end of the last one-minute candle shown. A one-minute candle is visible only when its minute ends at or before the replay time. Every chart, indicator and order check reads that value and builds larger candles from visible one-minute candles. The app advances one minute at a time and checks orders at each minute, so a skip stops at the minute that hits a stop or a target.
- **Order of work:** E01 builds the replay time in memory. E02 saves it on the backtest.
- **Why:** Today the app saves no replay position, and a skip shows all candles before it checks trades.

### AD-4 — Going back needs no open trade

- **Binds:** E01, E02, E03
- **Prevents:** An open trade that starts after the replay time.
- **Rule:** The app refuses to go back while any trade in the backtest is open. Otherwise the user can go back, including to before a closed trade. Going back keeps every closed trade, with its notes and tags. Charts show only the trade actions at or before the replay time, so an exit that replay has not reached stays hidden. Every closed trade still counts in results. A waiting order counts as open, so the user cancels it before going back.
- **Why:** The user wants to recover from clicking Next too far, and rejected a limit at the last trade action (2026-12-25). A trade taken twice counts twice until the user deletes one.

### AD-5 — A trade is a list of actions

- **Binds:** E03, E05, E06, E07
- **Prevents:** Two epics calculating different results for the same trade.
- **Rule:** A trade stores its actions in order: order placed, filled, added to, partly closed, stop moved, target moved, closed, cancelled. Each action has a UTC time, and a price and size where they apply. One shared module calculates status, open size, R and profit from the actions. Each entry stores its own stop and the R it risks. A trade's R is the sum of its entries' results in R, each measured against that entry's stop distance when it filled, so a later moved stop changes neither. A backtest can hold any number of open trades.

### AD-6 — Daily candles follow the New York trading day

- **Binds:** E01, E04, E08
- **Prevents:** Daily and 4-hour candles that differ between charts or from the user's TradingView chart.
- **Rule:** Each instrument has a trading-day start, set as a New York time that follows daylight saving. The default is 17:00. Daily and 4-hour candles are cut from that start, whichever time zone is selected. One shared function makes the cuts.
- **Why:** The user compares against OANDA charts (2026-12-25). Checked in TradingView that day: `OANDA:XAUUSD` and `OANDA:EURUSD` start the day at 17:00 New York. The app's prices come from Dukascopy, where gold restarts at 18:00, so the first 4-hour gold candle holds three hours of trading. Prices can differ slightly from OANDA.

### AD-7 — Each time converts with its own offset

- **Binds:** all
- **Prevents:** Candles that show one hour out on days before a clock change.
- **Rule:** One shared module converts UTC to the selected time zone and back. It uses the offset in force at that instant, never one offset for the whole chart. No other code does time zone arithmetic.

### AD-8 — Tagging runs on the server after the trade is saved

- **Binds:** E03, E05
- **Prevents:** A slow or failed AI call blocking a trade, and exit details reaching the entry tags.
- **Rule:** The app saves the trade first. The server then tags it in a separate step and retries later if the AI call fails. The entry-tag request contains the entry note and existing tags only. AI never changes prices, results or notes.

### AD-9 — Records stay as files, with a daily backup

- **Binds:** all
- **Prevents:** Losing the only saved copy of the user's trades.
- **Rule:** The server keeps one JSON file per record, as today. It writes each file to a temporary name and then renames it. It copies the data folder to a backup folder outside the repo once a day.

### AD-10 — New logic leaves the two large files

- **Binds:** all
- **Prevents:** Every epic editing `useStore.ts` and `ChartContainer.tsx` at once.
- **Rule:** Each epic moves the behaviour it changes into its own tested module and deletes the old version in the same piece of work. The old and new versions never both save the same record type.

## Consistency conventions

| Concern | Convention |
|---|---|
| Record identity | A `uid` made once and never reused. Tag definitions keep their slug `id`. Never use a Dexie `id` across browsers. |
| Links between records | By `uid`, never by name |
| Playbook of a trade | Every trade stores the `uid` of its playbook. A backtest stores none (user, 2026-12-26). |
| Times | UTC seconds for market times. The user's calendar day is calculated, not stored. |
| Candle time | The start of the candle's period |
| Instrument names | `<BASE>_<SOURCE>`, such as `GOLD_DUKA` |
| Sizes and money | Size in lots. Commission in US dollars per lot, round trip, stored on the backtest. |
| Deletes | Trades, playbooks and tags keep a deletion marker while any browser still holds its own copy |
| Order of checks in one minute | Fill first, then stop, then target, as today. When one minute touches both stop and target, the stop counts. |
| Failed saves | Show an error and keep the user's text on screen |
| Tests | Each domain module has its own test file. Tests never touch `backtester/server/data/`. |

## Stack

No epic needs a new framework. Installed versions, with the latest published version checked on npm on 2026-12-25:

| Name | Installed | Latest |
|---|---|---|
| React | 19.2.4 | 19.3.1 |
| TypeScript | 5.9.3 | 7.1.2 |
| Vite | 5.4.21 | 8.4.6 |
| Zustand | 5.0.12 | 5.1.1 |
| Lightweight Charts | 5.1.0 | 5.4.0 |
| Express | 5.2.1 | 5.3.0 |
| Vitest | 4.1.0 | 5.1.2 |
| Dexie | 4.3.0 | 4.4.7 (to be removed, AD-1) |
| Anthropic SDK | 0.106.0 | 1.25.0 |
| Node | 24.14.1 | not checked |

Keep the installed versions during the respec. Upgrade one only when an epic needs it, as its own change.

## Structural seed and operations

- **Running:** one command starts the app and the server on the user's computer. There is no other environment.
- **Trying a change:** start the server with `DATA_DIR` set to a scratch folder.
- **Before each change is finished:** run `npm test` and `npx tsc -b`.
- **Cost:** AI tagging is the only metered service.

```text
backtester/src/domain/   replay, trades, time, candles, results
backtester/src/store/    state on screen, one slice per area
backtester/server/       records, tagging, backups
```

```mermaid
erDiagram
  PLAYBOOK ||--o{ TRADE : "used by"
  BACKTEST ||--o{ TRADE : contains
  BACKTEST ||--o{ DRAWING : contains
  TRADE ||--|{ ACTION : "made of"
  TRADE ||--o{ NOTE : has
  TRADE }o--o{ TAG : "entry or exit"
```

## Contract index

| Contract | Status | Owning epic |
|---|---|---|
| Time zone, session and trading-day functions | To write | E01 |
| Replay time and stepping | To write | E01 |
| Backtest record | To write | E02 |
| Trade and action record | To write | E03 |
| Tag and tagging-status record | To write | E05 |
| Combination results | To write | E06 |
| News event record | To write | E07 |

## Capability map

| Epic | Main parts | Governed by |
|---|---|---|
| E01 Trustworthy times | Time, candle and replay modules | AD-3, AD-4, AD-6, AD-7 |
| E02 Backtests | Server, store | AD-1, AD-2, AD-3, AD-4 |
| E03 Place trades | Trade module, charts | AD-3, AD-4, AD-5, AD-8 |
| E04 Flexible charts | Charts | AD-3, AD-6 |
| E05 Notes become tags | Server | AD-1, AD-5, AD-8 |
| E06 Compare what works | Results module | AD-5 |
| E07 US news | Server, results module | AD-1, AD-5, AD-7 |
| E08 Chart tools | Charts, server | AD-1, AD-3, AD-6 |

AD-9 and AD-10 apply to every epic.

## Explicitly deferred decisions

| Decision | Owner | Settle when |
|---|---|---|
| Session hours (PRD OQ-3) | E01 | E01 design starts |
| How the chart library draws times across a clock change | E01 | E01 design starts |
| Trading-day start for Japan 225 and US shares | E01 | Checked against TradingView |
| Whether IndexedDB data other than trades needs copying to the server first | E02 | Before each record type moves |
| Partial closes and additions when calculating R | E03 | E03 design starts |
| Tags on drawn boxes (PRD OQ-4), and re-tagging an edited note | E05 | E05 design starts |
| Tagging quality check, model and daily spending limit | E05 | Before E05 ships |
| Lot sizes and conversion to US dollars | E03 | E03 story 4 is refined |
| News source (PRD OQ-1) | E07 | E07 design starts |
