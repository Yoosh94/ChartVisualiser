# Engine verification (`verify`)

## Verdict: PASS, with one real deviation (next-mode invalidation) and two minor issues

I wrote my own implementation from SPEC.md alone, without opening engine.py
(`agents/verify/indep.py`, which reads the raw Dukascopy CSVs itself and writes longs and shorts out
explicitly instead of mirroring prices). It reproduces **the whole universe exactly**:

- all **109,297 trades** (3 modes × 2 directions, 2020-01-02 → 2026-09-21), with the same trade set;
- **every trade column** (signal, arming bar, fill, prices, EMA, ATR, London time fields, IS/OOS flag,
  descriptors);
- **all 36 outcome columns for all 6 stop types** (655,782 trade × stop rows), with zero
  differences once the conventions below are adopted.

The four sample windows were compared first: 2020-03 (GMT plus the spring DST-mismatch weeks),
2023-07 (BST), 2024-10-21 → 11-08 (autumn mismatch week) and 2026-01. Every mismatch was traced to
its cause (§1.2). The engine audit (§2) found no lookahead, off-by-one error, DST/session error,
mirroring error or intrabar-rule error. All 10 random spot checks and 4 targeted DST/Sunday checks
agree by hand with the raw CSV text (§3).

Issues, in order of importance:

| # | Issue | Side at fault | Material? |
|---|---|---|---|
| **F1** | `next` mode also cancels when price trades through the signal candle's far side before filling. SPEC (and the engine's own docstring) says `next` is only "live for the single candle after the signal". engine.py:274 `inval=(np.nan if mode == 'trail' else l[i])` | engine | **Yes for `next`**: it drops 6,015 SPEC-valid fills (19%). Those fills are worse than average, so `next` looks better than SPEC `next`: candle stop IS E[TP1] −0.015R vs −0.043R. `fixed` and `trail` are unaffected. |
| **F2** | The last data session (2026-09-21) is partial. The data ends at 13:01 London, so its 49 trades are measured to 13:01, not 22:00. | engine (no completeness check) | Negligible now: only 3–4 trades per stop type are still open at the data end. It recurs after every mid-session data update. |
| **F3** | `leg` stop = extreme of bars `arm..sig`, where `arm` is the **last** wrong-side close. In **38%** of fixed trades the pullback's actual low/high came earlier in the same below/above-EMA run. | SPEC ambiguity (engine follows it literally) | Yes, for any conclusion about the `leg` stop ("the reversal swing low" is not what it measures in 38% of trades). Needs a decision, not a bug fix. |
| F4 | Pivot stop: "at/below the candle" instead of "beyond", and a fallback to the candle stop | engine behaviour documented in its docstring, not in SPEC | No: 27 and 99 trades out of 109,297. |
| F5 | Documentation nits: `gap_slip` sign comment; `leg_bars`/`pend_bars` count from the *last* trail candle; `mfe` vs `t_xR` disagree on exact touches; `sig_ts` is the bar open | engine docs | No (§4.5). |

Suggested fix for F1: `inval = l[i] if mode == 'fixed' else np.nan`. If the invalidation is
intended for `next`, add it to SPEC instead. Either way, rebuild only the `next` rows.

## PASS/FAIL per item

| Item | Result | Evidence |
|---|---|---|
| 3m bars from raw 1m (clock-aligned) | PASS | Same 794,420-bar index space, identical OHLC and signal-bar prices on all trades |
| 10 EMA (TV `ta.ema`, SMA seed) | PASS | max \|Δ ema_sig\| 2.7e-12. The earliest trades (bar 23 on 2020-01-02) also match, so the SMA seed is the TV one. My 12-day warm-up EMA converges to the same 2.7e-12. |
| ATR14 (Wilder, TV `ta.atr`) | PASS | max \|Δ atr_sig\| 3.6e-14 |
| Arming / first signal, long and short | PASS | `arm`, `first_sig`, `sig` identical on all trades; no bar closes exactly on the EMA, so ties never arise |
| `fixed` (incl. cancel on trade-through of the signal's far side) | PASS | identical, 29,991 trades |
| `trail` | PASS | identical, 54,206 trades; 13,895 of them re-priced to a later candle |
| `next` | **FAIL vs SPEC** | F1; matches exactly once the extra invalidation is added |
| 1m fill rule (strictly beyond the level, at max(level, open)) | PASS | `fill_k`/`fill_px` identical; 1,336 gap fills |
| `candle` stop | PASS | identical |
| `candle_b10`, `atr10`, `atr15`, `leg` stops | PASS | identical (for `leg` see F3) |
| `pivot` stop | PASS | identical given its definition (2-bar fractal, ≤ left / < right, confirmed by the signal close, ≤ 40 bars back, at/below the candle, candle fallback; F4) |
| Outcome metrics (`mfe_h`, `stopped_h`, `rclose_h`, `t_stop`, `t_max`, `t_xR`, `r_stop`, `amb_fill`, `risk`, `risk_atr`, `mae_eod`) | PASS | 0 differences over 655,782 rows (conventions in §1.2) |
| Session end (17:00 NY) incl. US-holiday early closes | PASS | `sess_ny` identical; the 68 sessions whose data stops before 17:00 NY (US-holiday closes at 13:00/14:30 NY, a few missing last minutes, the partial final session) end at their actual last bar |
| DST: London times, summer and winter | PASS | `lon_min`/`fill_lon`/`slot30`/`lon_dow` identical on all trades; hand-checked against the raw UTC rows (§3) |
| US/UK DST-mismatch weeks (spring and autumn) | PASS | 118 sessions close at 21:00 London; 7,670 fills in those weeks, none between 21:00 and 22:00 London; hand-checked 2020-03-09 and 2024-10-29 |
| Sunday evening / Friday close | PASS | 952 Sunday-evening fills, all assigned to Monday's session; orders cancel at Friday's last bar; arming carries over the weekend |
| No lookahead | PASS | §2.1 |
| No off-by-one on bar ranges | PASS | §2.2 |
| Conservative intrabar rules | PASS | as SPEC: stop bar's high ignored; fill bar touching the stop = −1R, max R 0 |
| Price mirroring for shorts | PASS | my shorts are written without mirroring and match exactly (prices identical, EMA within 1e-11) |
| Final (partial) session | minor FAIL | F2 |
| Trade descriptors | PASS | `gap_slip`, `sig_range_atr`, `sig_body_frac`, `close_ema_atr`, `ema_slope_atr` (5-bar), `leg_bars`, `pend_bars`, `sess_ldn`, `is_oos`, `year` identical (F5 for naming) |
| Spot checks (10 random + 4 targeted) | PASS | §3 |

---

## 1. Independent implementation (steps 1–2)

### 1.1 What I built from SPEC.md

`agents/verify/indep.py`:

- Raw CSVs are parsed with pandas and converted with zoneinfo.
- Sessions: `sess_ny` is the calendar date of (NY wall clock + 7 h).
- Bars: 3m bars are epoch-aligned buckets (`ts//180`).
- EMA and ATR: TV `ta.ema` and `ta.atr`, run from a 12-day warm-up per window.
- Signals: a per-direction state machine. A wrong-side close arms the side and cancels any order; the
  first counter-coloured candle closing on the trade side is the signal; one signal per leg; orders
  cancel at the session end.
- Orders: the three order modes, filled on 1m bars.
- Outcomes: computed on 1m bars to the session's last bar.

Ambiguities are exposed as options (`Opts`) so the comparison shows which convention the engine
uses.

### 1.2 Sample windows: first pass, then every mismatch explained

| Window | Engine trades | Mine, first pass | Matched | After resolution |
|---|---|---|---|---|
| 2020-03 | 1,467 | 1,543 | 1,467 | 1,467 / 1,467, 0 field diffs |
| 2023-07 | 1,363 | 1,426 | 1,363 | 1,363 / 1,363, 0 |
| 2024-10-21 → 11-08 | 942 | 1,003 | 942 | 942 / 942, 0 |
| 2026-01 | 1,337 | 1,404 | 1,337 | 1,337 / 1,337, 0 |

In the first pass, `fixed` and `trail` matched trade for trade in every window. The mismatches were:

| Mismatch (first pass) | Cause | Which side is wrong |
|---|---|---|
| 267 extra `next` trades on my side (76 / 63 / 61 / 67) | Engine applies the fixed-mode invalidation to `next` (F1) | **Engine vs SPEC** |
| `r_stop`/`rclose_*` on 36 trades | I used −1R for every stop. The engine exits a stop that is gapped through at that 1m bar's open (r_stop < −1R; 654 candle-stop trades over the full history, worst −5.6R). SPEC is silent. | Engine's choice is the realistic, conservative one, so I adopted it |
| `t_xR` off by 1–6 min on 9 trades | Exact touches (1m high == fill + x·risk). My R-space test lost them to float rounding. The engine tests in price space with no epsilon, so an exact touch counts when it survives rounding. Replicating that arithmetic gives 0 diffs. | Float noise, immaterial |
| `pivot` stop on 2.2% (window run) | Ties: equal lows on consecutive bars. The engine's fractal is ≤ on the left and < on the right. The rest (full run) is at/below vs strictly beyond, plus the candle fallback (F4). | Definition detail, now documented |
| `mae_eod` (full run) | My shortcut capped MAE at 1 when stopped; the engine reports the realised gap loss (> 1R), as its docstring says | Mine was wrong |

Conventions that SPEC does not state, which the engine uses and my implementation now matches:

- **Fill before invalidation.** When one 1m bar both breaks the entry and trades through the
  invalidation level, the fill wins. This makes 7.4% (fixed) and 8.5% (next) of candle-stop trades
  full-loss ambiguous fills.
- **Horizons.** `mfe_h` covers 1m bars with open < fill_ts + h·60, fill minute included, truncated
  at the session end.
- **Arming carries across sessions.** It carries across session breaks and weekends; only pending
  orders cancel at the session end.
- **`ema_slope_atr`** = d·(ema[s] − ema[s−5]) / atr[s].

### 1.3 Full history

`agents/verify/full_run.py` runs the same code over all 794,420 bars:

- Trade set identical per mode/direction (0 unmatched either way).
- Every trade column identical.
- Every outcome column identical for all six stops.
- Log: `agents/verify/full_run.log`.

The comparison covered edge cases in bulk:

- 13,895 trail re-pricings;
- 1,336 gap fills;
- 654 stops gapped through;
- ambiguous fills at 7–10% (candle stop);
- 3,283 trades hitting the 20R cap (candle stop);
- 952 Sunday-evening fills;
- 7,670 mismatch-week fills (333 of them in the last London hour, 20:00–21:00);
- 68 sessions whose data stops before 17:00 NY.

---

## 2. Audit of engine.py (step 3)

### 2.1 Lookahead: none found

- **Signal state machine** (`find_fills`, engine.py:237–275). Each bar's close and EMA are used
  only after the bar closes (step 2). A new order is live from the next bar's first 1m row
  (`range(i0[i], i1[i])` on later bars only). Trail re-pricing is applied at a bar's close and used
  from the next bar.
- **Stops are known before the fill.**
  - `candle`: the signal bar's low, taken at the signal close.
  - ATR: taken at the signal bar (`atr_arr[sig]`).
  - `leg`: `l[arm:sig+1]` (line 326).
  - `pivot`: only pivots with `j ≤ s−k` (line 318), i.e. confirmed by the signal close
    (`pivot_lows` confirms j at j+k).
  - `atr10/15`: taken from the fill price.
- **Descriptors** use the signal bar and the EMA at s and s−5 only. `pend_bars` and `gap_slip` are
  fill-time facts; that is fine at the fill, but they are not usable as signal-time filters.
- **Outcomes** start at the fill 1m row.

### 2.2 Off-by-one: none found

- `[i0, i1)` bar ranges; session end is inclusive (`k1 = end_idx[k0] + 1`).
- `sk` = the first bar with low ≤ stop (a `searchsorted` on −cummin, line 394).
- Horizons: `hk` = the count of bars with ts < ts0 + h (line 395). `end = min(sk, hk)`, so the
  stop bar's high is excluded.
- Mark-to-market is at the close of bar `hk−1`. `t_xR` uses `searchsorted` on cummax
  (lines 417–418).

All of this matched my loop implementation bar for bar.

### 2.3 Sessions and DST: correct

- **Computation.** `sess_ny = (ny_local + 7h) // 1d` (line 77) with zoneinfo offsets. London fields
  come from zoneinfo; `sess_ldn` folds Sunday into Monday (line 76).
- **Cancellation at the session end.** Pending orders are cancelled on the last bar of a session
  (line 267), and a signal on a session's last bar never creates an order (line 273).
- **Outcome horizon.** Outcomes stop at the session's last row, so they follow the data on
  mismatch weeks (21:00 London), US-holiday early closes and Friday closes.
- **Only gap:** there is no check that a session's data actually runs to 17:00 NY (F2).

### 2.4 Conservative intrabar rules: as SPEC

- A bar whose low reaches the stop is the stop, and its high is ignored.
- A fill bar touching the stop gives `amb_fill = 1`, exit at the stop (−1R), max R 0 (line 405).
- The fill bar's high legitimately counts toward MFE otherwise. The fill happens when price first
  exceeds the level, so the bar's high is reached at or after the fill.
- **The ambiguous fills need a specific bound** (useful for anyone quantifying this bias). For
  `fixed`/`next` with a stop at or beyond the signal candle's far side (true for candle,
  candle_b10, pivot and leg on 100% of trades), an ambiguous fill's counterfactual is either a loss
  (high first) or **no trade** (low first, so the order is cancelled). It is never a winner. The
  engine's number is therefore the lower bound, and *dropping* the ambiguous trades is the upper
  bound. For `trail` (no invalidation) dropping them is not a bound.

  IS, gross, eod, E[TP1] engine → with ambiguous fills dropped:

  | Mode, stop | All day | 06:00–10:00 London |
  |---|---|---|
  | fixed, candle | −0.008 → +0.074 | −0.020 → +0.052 |
  | fixed, candle_b10 | +0.017 → +0.053 | +0.004 → +0.037 |
  | fixed, pivot | +0.017 → +0.018 | not computed |

  So for tight stops, the unresolved minute is worth about as much as any edge the other agents
  are looking for.

### 2.5 Mirroring: correct

`mirror_bars` and `mirror_m1` negate o/c and swap-negate h/l, and the EMA is negated. ATR is
invariant. Entries, invalidations, gap fills (min(level, open)), stops gapped through
(max(stop, open)), pivots (a mirrored fractal equals the mirrored tie rule) and outcomes all map
back correctly. My unmirrored short code matches all 53,881 shorts exactly.

### 2.6 Stop definitions

- **Pivot confirmation timing:** correct (see 2.1).
- **ATR at the signal bar:** correct.
- **`leg`:** lookahead-free, but see F3 for what it measures.

---

## 3. Spot checks by hand (step 4)

Each check prints the raw CSV rows *as text* (UTC) with their London time and rebuilds the 3m bars
from them (`agents/verify/spot_check.py`; output in `spot_check_random.txt` and
`spot_check_dst.txt`). The arming, signal, fill, stop and max R below were read off those rows by
hand. Random sample seed: 20260927.

| # | trade_id | Fill (London; raw UTC) | Signal / order (hand) | Fill (hand) | Stop / risk | Max R (hand) | Engine |
|---|---|---|---|---|---|---|---|
| 1 | 3m10-trail-S-1597831140 | Wed 2020-08-19 10:59 BST (09:59 UTC) | arm 10:39 close 1993.988 > EMA 1993.786; 10:54 first bullish close below EMA (1988.735 < 1990.640), sell stop 1987.305 | 10:59 low 1986.735 < 1987.305, open 1987.765 → 1987.305 | 1988.855 / 1.55 | 0.85/1.55 = **0.548**; stop +4m | 0.5484, t_stop 4 |
| 2 | 3m10-fixed-S-1662017760 | Thu 2022-09-01 08:36 BST | arm 08:24; 08:33 bullish below EMA 1706.183 | 08:36 low 1705.444 < 1705.538, open 1706.098 → 1705.538 | 1706.188 / 0.65 | low 1700.458 at +62m → **7.815**; within 60m: 1700.618 → 7.569; 1R (1704.888) first at +13m; stop +101m | 7.8154, mfe_60 7.5692, t_1R 13, t_stop 101 |
| 3 | 3m10-fixed-L-1777021980 | Fri 2026-04-24 10:13 BST | arm 09:54 close 4689.515 < 4689.544; 10:06 first bearish above EMA, buy stop 4694.005 | 10:13 high 4695.235 > level, open 4693.405 → 4694.005 | 4690.285 / 3.72 | 2.53/3.72 = **0.680**; stop +9m; Friday close 21:59 BST, next row Sun 23:00 BST | 0.6801 |
| 4 | 3m10-trail-L-1692687780 | Tue 2023-08-22 08:03 BST | arm 07:51; 08:00 bearish above EMA | 08:03 high 1898.905 > 1898.815 → 1898.815 | 1898.005 / 0.81 | 5.59/0.81 = **6.901**; within 60m 3.975; 1R first at +16m; stop +339m | 6.9012, 3.9753, t_1R 16 |
| 5 | 3m10-next-L-1663287120 | Fri 2022-09-16 01:12 BST | arm 00:54; 01:09 bearish above EMA | 01:12 high 1663.904 > 1663.855, but the same minute's low 1663.398 ≤ stop 1663.414 | 1663.414 / 0.441 | ambiguous fill → **0**, −1R | amb 1, 0 |
| 6 | 3m10-fixed-S-1768827240 | Mon 2026-01-19 12:54 GMT (MLK day) | arm 12:45; 12:51 bullish below EMA | 12:54 low 4667.815 < 4668.225 → 4668.225; same minute's high 4670.835 ≥ stop | 4669.285 / 1.06 | ambiguous → **0**; holiday session ends 19:28 GMT = 14:28 EST | amb 1, 0 |
| 7 | 3m10-fixed-L-1583232120 | Tue 2020-03-03 10:42 GMT | arm 10:27; 10:39 bearish above EMA | 10:42 high 1599.498 > 1599.218 → 1599.218 | 1598.495 / 0.723 | 0.57/0.723 = **0.788**; stop +13m | 0.7884 |
| 8 | 3m10-trail-S-1629308700 | Wed 2021-08-18 18:45 BST | arm 18:21; first signal 18:39 (sell stop 1781.468); 18:42 bullish below EMA without a fill, so the order trails up to 1781.518 | 18:45 low 1781.468 < 1781.518 → 1781.518; same minute's high 1781.748 ≥ stop 1781.658 | 1781.658 / 0.14 | ambiguous → **0** | amb 1, 0, sig ≠ first_sig |
| 9 | 3m10-fixed-S-1578678360 | Fri 2020-01-10 17:46 GMT | arm 17:21; 17:39 doji (not a signal); 17:42 bullish below EMA | 17:46 low 1558.175 < 1558.408, open 1558.568 → 1558.408 | 1558.725 / 0.317 | 0.233/0.317 = **0.735**; stop +2m on an exact touch | 0.7350, t_stop 2 |
| 10 | 3m10-trail-L-1587570120 | Wed 2020-04-22 16:42 BST | arm 16:30; 16:36 bearish above EMA; 16:39 bullish, no fill | 16:42 high 1710.778 > 1710.518, open 1710.288 → 1710.518 | 1708.608 / 1.91 | 0.443/1.91 = **0.232**; stop +13m | 0.2319 |
| 11 | 3m10-fixed-S-1583785440 | Mon 2020-03-09 20:24 GMT, US on EDT / UK on GMT | arm 20:09; 20:18 bullish below EMA | 20:24 low 1674.908 → 1675.008 | 1675.875 / 0.867 | **0.115**; session's last row 20:59 UTC = 20:59 London = 16:59 EDT, next row 22:00 UTC | 0.1153 |
| 12 | 3m10-fixed-L-1730234880 | Tue 2024-10-29 20:48 GMT, UK back on GMT / US still EDT | arm 20:36; 20:45 bearish above EMA | 20:48 high 2773.755 > 2773.715 | 2773.275 / 0.44 | **0.916**; last row 20:59 London, next 22:00 | 0.9159 |
| 13 | 3m10-fixed-L-1583705400 | Sun 2020-03-08 22:10 GMT (session opens 22:00 London) | armed by **Friday** 21:57 close below EMA; Sunday 22:03 bearish above the EMA after a $21 weekend gap | 22:10 high 1700.425 > 1699.905 | 1688.015 / 11.89 | **0.044**; belongs to Monday's session (ends Mon 20:59 London) | 0.0437 |
| 14 | 3m10-fixed-S-1704670320 | Sun 2024-01-07 23:32 GMT | arm 23:18; 23:27 bullish below EMA | 23:32 **opened** 2044.165 below the 2044.175 level, so filled at the open (gap_slip 0.01) | 2044.555 / 0.39 | **0.359**; session = Monday, ends 21:59 GMT = 16:59 EST | 0.3590 |

Trades 1–4, 8 and 10 (BST) sit at UTC+1 and trades 6, 7 and 9 (GMT) at UTC+0, as they should.

---

## 4. Findings in detail

### F1: `next` mode gets the fixed-mode invalidation (engine.py:274)

**Reproduce.** Signal 2026-01-05 13:36 GMT (long): bar O 4409.675, H 4412.275, L 4407.808,
C 4408.078, EMA 4407.441; armed by the 13:30 close at 4403.515 < EMA 4406.790.

1. In the next bar, the 13:39 1m trades 4407.055, at/below the signal low. The engine cancels here.
2. The 13:40 1m then breaks 4412.275. Under SPEC this is a `next` fill at 4412.275.
3. The engine has `3m10-trail-L-1767620400` (same signal, same fill) but no
   `3m10-next-L-1767620400`.
4. That dropped trade would have run 9.7R without being stopped (candle stop).

**Effect over the full history** (`reports/verify_next_effect.csv`; IS, gross, eod):

| Stop | Window | Engine `next` n / P(≥1R) / E[TP1] / E[TP2] | SPEC `next` n / P(≥1R) / E[TP1] / E[TP2] | Dropped trades n / E[TP1] / ambiguous share |
|---|---|---|---|---|
| candle | all day | 18,583 / 0.492 / −0.015 / −0.007 | 23,059 / 0.478 / −0.043 / −0.035 | 4,476 / −0.159 / 23% |
| candle | 06:00–10:00 | 3,261 / 0.491 / −0.019 / −0.019 | 4,051 / 0.481 / −0.038 / −0.033 | 790 / −0.119 / 21% |
| candle_b10 | all day | 18,583 / 0.507 / +0.018 / +0.018 | 23,059 / 0.499 / +0.001 / +0.002 | 4,476 / −0.067 / 13% |
| candle_b10 | 06:00–10:00 | 3,261 / 0.505 / +0.009 / +0.017 | 4,051 / 0.503 / +0.005 / +0.013 | 790 / −0.013 / 11% |
| pivot | all day | 18,583 / 0.477 / +0.014 / +0.014 | 23,059 / 0.476 / +0.013 / +0.013 | 4,476 / +0.008 / 0.3% |

**Why it flatters `next`.** The dropped trades are the ones whose next candle first traded through
the signal low and then broke the high. With tight stops, many of those are ambiguous full-loss
fills, so removing them lifts `next`.

**Materiality.** Any comparison of `next` with `fixed`/`trail`, and any `next` result with the
candle or candle_b10 stop (+0.02–0.03R all day), is affected. With the pivot stop the effect is
negligible. `fixed` and `trail` are untouched.

### F2: partial final session

**Reproduce.** The data ends 2026-09-21 13:01 London, but that session's 49 trades are measured
"to eod". For example, `3m10-fixed-S-1789956060` (fill 03:01 London) has candle-stop
`stopped_eod = 0` and `rclose_eod = 3.668`, marked at 13:01 instead of 22:00. Only 3 (candle,
candle_b10) or 4 (other stops) of the 49 are still open at the data end.

**Materiality.** Negligible (OOS has 28,052 trades), but it recurs after each data update.

**Fix.** Flag or drop fills whose session's last 1m bar is not at 17:00 NY *and* is the last bar
in the data.

### F3: `leg` measures from the last wrong-side close, not the whole pullback

**Reproduce.** `3m10-fixed-L-1672761600`: the pullback closed below the EMA on 19 consecutive bars
(14:57–15:51 GMT, 2023-01-03), with its low 1827.525 at 15:36. `arm` is the last close below
(15:51), so the `leg` stop is 1830.875, $3.35 above the pullback's actual low.

**Materiality.** Over all fixed trades, the whole below/above-EMA run has a more extreme low/high
than `leg` in **38.2%** of cases. SPEC's wording ("extreme of the whole leg since arming", with arm
= the last close on the wrong side) supports both readings, and the engine docstring calls it "the
reversal swing low". The lead or the stops agent should decide whether `leg` should span the whole
wrong-side run.

### F4: pivot details (negligible)

**At/below vs beyond (27 trades).** The engine takes the most recent swing low at or below the
signal low (line 321). When that swing low equals the signal low exactly (a double bottom), the
pivot stop is the candle stop; SPEC's "beyond" would look further back. Example:
`3m10-fixed-S-1621809120`.

**Fallback (99 trades).** When no swing is found within 40 bars, the stop falls back to the candle.

### F5: documentation nits (no effect on results)

- **`gap_slip`** is always ≥ 0 and is *adverse* slippage: a fill beyond the level after a gap. The
  comment above it (engine.py:490) says "positive = in the trade's favour", which applies to
  `close_ema_atr` and `ema_slope_atr` but not to `gap_slip`.
- **`leg_bars` = sig − arm and `pend_bars` = fill_bar − sig** both use the *last* trail candle. For
  25.6% of trail trades, `pend_bars` understates how long the order was pending. Use
  `fill_bar − first_sig` for that.
- **`mfe_eod ≥ x` with `t_xR` = NaN** occurs on 79 / 62 / 25 rows for x = 1 / 2 / 3 (of 655,782).
  These are exact touches, with R stored as float32 while `t_xR` is computed in price space.
  Hit rates from `mfe ≥ tp` count them; `t_xR` does not.
- **`sig_ts` is the signal bar's open**; the signal is known at `sig_ts + 180`. **`lon_min`,
  `slot30`, `lon_dow`** refer to the **fill**. **`mae_eod`** is a positive magnitude (≥ 1 when
  stopped).
- **Sunday-open signals** come from EMAs distorted by the weekend gap: 952 Sunday-evening fills,
  for example trade 13 above with an $11.89 candle stop. They follow the rules, but the trader may
  want to exclude the first minutes after the Sunday open.

---

## 5. Reproduce

All scripts are in `agents/verify/`. Intermediates go to a scratch work folder (`compare.WORK`),
not the project.

```
python agents/verify/explore_raw.py        # raw data integrity: no dups, no bars in the NY break, no Saturday bars
python agents/verify/compare.py --save j_default.pkl                                  # first pass (SPEC-only reading)
python agents/verify/compare.py --next-low-cancel --stop-r gap --txr px_mirror --save j_v3.pkl   # 4 windows, 0 diffs
python agents/verify/stops_check.py && python agents/verify/resim_all.py            # 6 stops, windows
python agents/verify/full_run.py > agents/verify/full_run.log                       # full history (~5 min)
python agents/verify/session_checks.py     # session ends, mismatch weeks, holiday closes, partial final session
python agents/verify/next_effect.py        # F1 effect -> reports/verify_next_effect.csv
python agents/verify/spot_check.py         # 10 random trades (seed 20260927); pass trade_ids for specific ones
python agents/verify/examples.py           # reproducing examples for F1-F3
```
