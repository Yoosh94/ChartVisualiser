# Gold 10-EMA pullback study — shared spec

Every agent on this study works from this file and imports `engine.py`. **Do not edit `engine.py`,
`build_universe.py` or anything under `output/`** — if you believe the engine is wrong, say so in
your report and final message (with a reproducing example) and work around it only inside your own
folder.

## The strategy (as the trader described it)

- Instrument: gold, XAU/USD. Data: Dukascopy BID 1-minute bars, 2020-01-02 → 2026-09-21
  (`backtester/public/data/GOLD_DUKA/<year>.csv`, UTC). **All user-facing times are London time
  (Europe/London, GMT/BST aware).** "06:00" means 06:00 on a London clock all year.
- Chart: 3-minute candles, 10-period EMA (TradingView `ta.ema` formula).
- **Long:** the first *bearish* 3m candle (close < open) that *closes above* the 10 EMA. Buy the
  breakout of that candle's high. Stop below.
- **Short (mirror):** the first *bullish* candle that *closes below* the 10 EMA. Sell the breakdown of
  its low. Stop above.
- "First" resets each time a candle closes on the other side of the EMA (a close below the EMA arms
  the long side; a close above arms the short side). Each EMA leg gives at most one trade per side.
- Entry-order handling — three variants are tested (`mode`):
  - `fixed`: order stays at the first signal candle's high; cancelled by a 3m close below the EMA,
    or if price trades at/below the signal candle's low before filling.
  - `trail`: each later bearish candle that still closes above the EMA (without filling) moves the
    order down to its own high; cancelled by a 3m close below the EMA.
  - `next`: order is live for the single candle after the signal only.
  - All modes cancel at the end of the gold session (17:00 New York = 22:00 London most weeks).
- Fills are resolved on 1m bars: a buy fills when a 1m high is strictly above the order level, at
  max(level, 1m open). Trades are measured to the end of that session ("eod"). Fills in a final
  session the data hasn't finished (e.g. data ending mid-day) are dropped.
- (Fixed after verification, 2026-09-26: `next` originally also had `fixed`'s cancel-on-low rule,
  which dropped ~6k valid `next` fills. `fixed`/`trail` rows were unaffected.)
- **Conservative intrabar rule:** within a 1m bar the order of high and low is unknown, so a bar whose
  low reaches the stop is a stop and its high is ignored. A fill bar that also touches the stop is a
  full loss with max-R 0 (`amb_fill = 1`, ~3–10% of trades with tight stops). This biases tight stops
  slightly pessimistic; quantify it where it matters rather than silently changing it. In `fixed`
  mode with any stop at/beyond the signal candle's far side, an ambiguous fill is either a loss
  (high first) or no trade at all (low first → the order is cancelled), never a winner — so the
  engine's figure is a lower bound and dropping the ambiguous trades is an upper bound. In `trail`
  and `next` dropping them is not a bound. `agents/timing/evalkit.py` (`add_fill_bar`,
  `amb_variant`) re-scores them under 'pess' / 'mid' / 'opt'.
- The trader's hypotheses to test: this works best (a) at higher-timeframe levels, (b) at 15m/30m
  supply & demand zones (reversals), (c) in the 06:00–10:00 London volatility window, (d) in the
  direction of the 15m/30m trend after a pullback to the 15m 9 EMA.

## What the trader wants out of it

- The **optimal (dynamic, structure-based) stop**.
- **When** the setup works: which levels / zones / trend conditions / time slots.
- The **distribution of max R per trade** (how far it ran in R before the stop; capped at 20R) and of
  **time**, so they can pick their own exit. Target is ≥ 1R.

## Files

```
engine.py              shared engine (load_m1, make_bars, ema, atr, find_fills, compute_stops,
                       simulate_outcomes, build_universe, load_universe, view, tp_outcome_r, summarize)
build_universe.py      python build_universe.py --tf 3 --ema 10   (already built: output/universe_3m_ema10.pkl)
verify_engine.py       self-checks (all pass)
agents/<name>/         YOUR scripts go here
features/<name>.pkl    YOUR per-trade feature table (see "Feature tables")
reports/<name>.md      YOUR findings (+ any CSVs as reports/<name>_*.csv)
```

## Data you can use

- `m1 = engine.load_m1()` → dict of numpy arrays, one row per 1m bar (2.38M rows):
  `ts` (epoch s UTC, bar open), `o h l c v`, `lon_min` (minute of day, London), `lon_dow` (0=Mon),
  `lon_day` (London date as days since epoch), `lon_off` (London UTC offset, s), `sess_ny`
  (session date — gold session closing 17:00 NY — as days since epoch), `sess_ldn` (London calendar
  date with Sunday-evening bars folded into Monday), `sess_end_idx` (last 1m row of the NY session).
- `b = engine.make_bars(m1, tf)` → clock-aligned bars (`ts` = bar open, `o h l c v`, `i0 i1` = the
  bar's 1m rows as [i0, i1), `sess_ny`, `sess_ldn`, `lon_min`). A bar is known only at its close,
  i.e. after 1m row `i1-1`. For 3m bars this is exactly the bar index space used by the universe.
- `trades, outcomes = engine.load_universe(3, 10)`:
  - `trades` (109k rows, one per fill; all 3 modes, both directions): `trade_id, tf, ema_n, mode,
    dir (+1 long / -1 short), sig (3m bar index of the signal candle whose high/low was filled),
    first_sig, arm (3m index of the arming bar = last close on the wrong side of the EMA before the
    signal), fill_bar (3m index of the fill), fill_k (1m row of the fill), sig_ts, fill_ts, entry_level,
    fill_px, sig_o/h/l/c, ema_sig, atr_sig (3m ATR14 at signal), gap_slip, sig_range_atr, sig_body_frac,
    close_ema_atr, ema_slope_atr, leg_bars, pend_bars, lon_min, lon_dow, slot30 ('06:30'…), sess_ny,
    sess_ldn, is_oos, fill_lon ('YYYY-MM-DD HH:MM' London), year`.
  - `outcomes` (one row per trade × stop type): `stop_type` in `candle` (signal candle low/high),
    `candle_b10` (candle ∓ 0.10·ATR), `pivot` (most recent confirmed 3m swing low/high at or beyond
    the candle's extreme, 40-bar lookback, falls back to the candle), `leg` (extreme from the arming
    bar — the *last* wrong-side close — through the signal bar; in ~38% of trades the pullback's
    true extreme came earlier in the same wrong-side run, so `leg` is not the full swing),
    `atr10`/`atr15`
    (1.0/1.5·ATR from fill); columns `stop_px, risk ($), risk_atr, mfe_<h>` (max R before stop within
    h minutes, h ∈ 15/30/60/120/240/480/eod), `stopped_<h>, rclose_<h>` (R at h: stop R if stopped,
    else mark-to-market), `t_stop, t_max` (minutes), `mae_eod, r_stop, amb_fill, t_<x>R` (minutes to
    first reach +x R before the stop, x ∈ 0.5/1/1.5/2/3/4/5).
- `engine.view(trades, outcomes, stop_type, mode)` joins them. `engine.tp_outcome_r(df, tp, horizon,
  spread)` gives per-trade R for a fixed TP; `engine.summarize(...)` gives hit rates + expectancy.
- Custom stops (e.g. "beyond the zone"): call `engine.simulate_outcomes(m1_or_mirrored, fill_k,
  fill_px, stops)` — for shorts pass `engine.mirror_m1(m1)` and **negated** fill prices/stops
  (see `build_universe` for the exact pattern). Column order is `engine.OUTCOME_COLS`.
- Other chart timeframes / EMA lengths: `python build_universe.py --tf 5 --ema 10` etc. writes
  `output/universe_<tf>m_ema<n>.pkl` — only the timing agent builds these.

## Day / week / month conventions (both are tested)

- `ny`: day = the gold session closing 17:00 New York (opens 23:00 London, closes 22:00 London most of
  the year; one hour earlier in London during the US/UK DST mismatch weeks). Week = the Mon–Fri
  sessions (opens Sunday 23:00 London). Month = sessions whose session date is in that month.
- `ldn`: day = 00:00–24:00 London, Sunday-evening bars folded into Monday, day open = first bar at/after
  00:00 London. Week = Monday 00:00 London onwards. Month = London calendar month.
- Asia range (same in both): the bars from the session open (23:00 London) to 06:00 London. Its
  high/low exist only from 06:00 London onwards.

## Evaluation protocol (everyone)

- **In-sample (IS) = fills before 2025-01-01 London (`is_oos == False`). Out-of-sample (OOS) =
  2025-01-01 → 2026-09-21.** Explore, rank and choose on IS only. Report OOS only for the handful of
  configurations you actually recommend, and say plainly if they fail OOS.
- Default focus window: fills 06:00–10:00 London (`lon_min` in [360, 600)). Also report the rest of
  the day where it is a useful control.
- Default view for comparing contexts: `mode='fixed'`, `stop_type='candle_b10'`; check that a finding
  also holds for `stop_type='pivot'` and for `mode='trail'` before calling it robust.
- **Benchmark:** unfiltered, the setup behaves like a random walk — P(max R ≥ x before stop) ≈
  1/(1+x) (50% at 1R, 33% at 2R, 25% at 3R) and gross expectancy ≈ 0. A context is interesting only if
  it beats that curve and the unfiltered baseline by more than noise.
- Metrics to report per segment: n (IS and OOS), trades per month, hit-rate curve P(mfe_eod ≥ x) for
  x ∈ {0.5, 1, 1.5, 2, 3, 4, 5}, expectancy for TP ∈ {1, 1.5, 2, 3} at eod, median max R, median
  t_max, and a 95% CI for the expectancy from a bootstrap **by session** (trades on the same day are
  correlated).
- **Costs: the trader asked us to ignore spread/commission for now. Report and rank everything
  gross (`spread=0`).** Don't spend effort on cost modelling; at most one sentence noting how small
  the median stop is in dollars where that is relevant.
- Minimum sample: don't rank any segment with fewer than 100 IS trades; show n everywhere.
- Many segments get tested across agents, so expect some to look good by luck. Prefer findings that
  are monotonic / make market sense / hold across both directions, modes and stops, and across years.
- **No lookahead.** Anything used as a filter must be knowable at the signal candle's close (levels
  from completed periods; zones only after their defining move has closed; HTF indicators from the
  last *completed* HTF bar, or the forming bar's extreme so far). State how you ensured this.

## Feature tables

Write `features/<name>.pkl`: a pandas DataFrame **indexed by `trade_id` covering every trade in
`output/universe_3m_ema10.pkl`** (all modes, both directions), with your context columns (bool /
category / float; prefix column names with your agent name, e.g. `lvl_`, `zone_`, `trend_`,
`time_`). Keep a script that regenerates it end to end (`python agents/<name>/build_features.py`)
because the universe may be rebuilt if the verifier finds a bug. The synthesis step joins all
feature tables to search combinations, so make the columns self-explanatory and document them in
your report.

## Machine limits

The trader is using this PC while we run: ~7 GB RAM free, 22 cores. Keep each Python process under
~2 GB, use at most 4 worker processes, and avoid materialising huge long-format frames (109k trades ×
6 stops is fine; × hundreds of variants is not — loop and aggregate instead). Don't touch the running
app (ports 5173/8787) or `backtester/server/data/` unless your task says so.

## Your report (`reports/<name>.md`)

Lead with the answer: what works, what doesn't, how sure you are (n, CI, IS vs OOS). Then the
evidence tables. Then exact definitions of every feature you built and how lookahead was avoided.
Keep it tight — the trader reads the synthesis, the synthesis reads you.
