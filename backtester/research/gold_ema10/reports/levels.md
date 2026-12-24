# Higher-timeframe levels (agent `levels`)

All results are gross R (no spread). Default view: 06:00–10:00 London fills, `mode=fixed`, `stop=candle_b10`. IS = 2020–2024 and OOS = 2025-01-01 → 2026-09-21. I chose on IS, and OOS is shown only for the definitions I recommend. CIs are 95% session bootstraps (2,000 draws, resampled by `sess_ny`). "diff" means the segment's expectancy minus that of all other trades in the same view; long/short splits compare against the other trades of the same direction.

## Answer

**No higher-timeframe level filter is confirmed. The trader's hypothesis is not supported by this data.**

1. **Level × interaction (Q1).**
   - Touching *any* level adds almost nothing. With the default window and tolerance (IS, ny, n=2258): E@1R is +0.029 [−0.01, +0.07], diff is +0.058 [−0.00, +0.12], and the random walk is 0.
   - By family (touch, IS, ny). Pivot is shown because candle-stop differences of a few hundredths of R can be amb_fill artefacts (see T7), and the pivot stop has almost no ambiguous fills:

     | family | diff@1R, candle_b10 | diff@1R, pivot | n |
     |---|---|---|---|
     | previous day | +0.070 | +0.004 | 1264 |
     | opens | +0.076 | +0.090 | 859 |
     | Asia range | −0.004 | −0.058 | 1116 |
     | previous week | −0.036 | −0.084 | 538 |
     | previous month | −0.117 | −0.032 | 148 |
     | any level | +0.058 | −0.021 | 2258 |

     On candle_b10, the signs of these family results are stable across all 12 window × tolerance settings (T3). **Only the opens (i.e. DO) keep their edge on the pivot stop.** The previous-day and any-level effects are candle-stop-only; PDH touch, for example, is +0.112 on candle_b10 and −0.075 on pivot. So they don't count as level effects.
   - **The one IS candidate is "the pullback touched the day open (DO)".** In the ny convention: n=702 IS (11.7 trades/month); P(≥1R) 0.546 vs 0.502 baseline and 0.500 random walk; E@1R +0.091 [+0.02, +0.17]; diff +0.105 [+0.03, +0.18].
     - It is positive for longs and for shorts, in 8 of 8 view × direction cells (fixed/trail × candle_b10/pivot; the ldn version is positive in 5 of 8), in 5 of 5 IS years, and in all 12 window/tolerance settings.
     - It needs an actual touch. Being on the right side of DO without touching it gives +0.003, and the opposing side gives −0.028.
     - It is not a volatility proxy: it wins in 4 of 5 quintiles of pre-signal range.
     - It is not an amb_fill artefact. It holds on fixed/pivot (diff +0.092 [+0.01, +0.18], amb ≈ 0.1%); trail/pivot is weaker, at +0.034 [−0.03, +0.10]. On candle_b10 its ambiguous-fill share is 3.3% vs 3.1% for the rest. Re-scoring the ambiguous fills with the timing agent's `mid` / `opt` treatments gives diffs of +0.110 / +0.111 (engine rule: +0.105). In trail mode DO touches have fewer ambiguous fills (3.9% vs 5.2%), which accounts for about 0.01 of the +0.079.
     - DO and PDC are essentially one level. The median gap is 0.50 ATR for ny and 0.03 ATR for ldn, and 78–86% of DO touches also touch PDC.
   - **The DO candidate does not survive OOS.** In the default view, n=163 (7.9 trades/month), E@1R +0.018 [−0.12, +0.16], diff +0.031 [−0.12, +0.19].
     - The other views remain positive but not significant: trail/candle_b10 diff +0.089 [−0.03, +0.20], fixed/pivot +0.040, trail/pivot +0.071. All 8 ny view × direction cells are positive OOS (+0.03 to +0.11), but these cells share most of their trades, so they are not 8 independent confirmations.
     - The ldn version is mixed OOS: fixed/candle_b10 −0.017, trail/pivot +0.133 [+0.02, +0.24].
     - By year: 2025 +0.15, 2026 −0.17.
     - The IS pattern "only in 06–10, ≈0 in the rest of the day" does not replicate either. OOS, 00–06 is +0.09 and 10–24 is −0.08.
     - Verdict: the sign holds OOS for ny, but at about a third of the IS size in the default view, and with 163–294 OOS trades it cannot be distinguished from zero. It is at most a small tilt. Don't trade it as a filter on its own.
   - Multiple testing: each window × tolerance setting ranks about 64–92 segments with n ≥ 100. In each setting 4–15 had a diff CI above 0, against ≈2 expected by chance. But these are largely the same DO/PDC effect counted several times (touch ⊃ reclaim, family ⊃ level, DO ≈ PDC).
2. **Bounce vs sweep vs reclaim (Q2): no interaction type works as a class.**
   - Bounces are rare: 100 IS trades across all levels combined, and fewer than 100 per family at k ≤ 0.10. They show no edge (diff −0.005).
   - Sweeps are positive at prev-day levels and opens but negative at prev-week/month levels.
     - The best sweep is prev-day, ny: n=200, E@1R +0.180 [+0.04, +0.31]. It holds on fixed/pivot (+0.168 [+0.02, +0.30]) and has half the ambiguous-fill share of the other trades (1.5% vs 3.2%; diff +0.170 with those fills removed). But it fails the trail check (+0.054, n=332), is weaker under ldn (+0.088), and is negative outside 06–10. It is not recommended.
   - "Reclaim" as specified mostly means *price crossed the level at some point in the last ~70 minutes*. It is 48% of trades at W=20. It is mildly positive only at DO/PDC/PDH.
   - Restricting interactions to the pullback leg itself (W=0) made the IS DO result slightly larger, and it then failed OOS (ny −0.024, ldn −0.121).
3. **ny vs ldn day convention (Q3): no material difference.**
   - Weekly, monthly and Asia levels come from the same bars in both conventions.
   - Daily levels and opens differ by at most the 1-hour break, and the results are within noise of each other: DO touch IS diff +0.105 (ny) vs +0.074 (ldn); OOS +0.031 vs −0.017.
4. **Level-based stop (Q4): worse than candle_b10 on the same trades. Keep candle_b10.**
   - The stop is L − tol − 0.1·ATR. It is about 2× wider: median 1.86 ATR ($1.64) vs 0.96 ATR ($0.86).
   - Its hit curve sits on the random walk: P(≥1R) 0.497, P(≥2R) 0.323 (ny fixed, n=2258).
   - E@1R is −0.006 vs +0.029 for candle_b10 IS, and −0.024 vs +0.008 OOS.
   - On DO-touch trades, a stop just beyond DO gives +0.056 vs +0.091 IS.
   - candle_b10 wins even though it carries the conservative same-bar penalty (amb_fill 3.1% vs 1.5%). Re-scoring ambiguous fills only widens the gap. IS ny E@1R for candle_b10 is +0.029 / +0.050 / +0.061 (pess / mid / opt), against −0.006 / +0.003 / +0.009 for the level stop.
5. **Room to run (Q5): the next opposing level does not shape the max-R distribution.**
   - P(≥1R) is 0.49–0.52 in every room bucket, from < 0.5R to > 5R.
   - The chance of reaching the level, and of passing it once reached, match a null in which the level distances are shuffled across trades. For example, P(pass | reach) is 0.845 vs null 0.844 [0.824, 0.859]. The one exception, ldn fixed/candle_b10 at 0.865, sits just *above* the null band: levels were passed more often, not less.
   - Where the maximum excursion ends relative to the level shows no pile-up just short of it: 1 of 120 bins is outside the null band.
   - A TP just before the next level earns +0.005R, the same as fixed 1R/2R (+0.002/+0.004). Skipping trades with < 1R of room changes nothing.
   - Don't exit at the next level for the level's sake.

**Things that looked wrong or ambiguous (engine/spec).** No engine bugs found. The level outcomes use `engine.simulate_outcomes` unchanged. `agents/levels/verify_levels.py` re-derives 48k level values and 48k level×trade interactions with a naive datetime/loop implementation: 0 mismatches.
- *Spec gap (ldn):* 9 London holiday dates contain only the 23:00–24:00 hour before a closed day (e.g. 2023-12-25, 2025-01-01). Taken literally, the next day's PDH/PDL would be a 1-hour range. I fold such stub days into the next day, as with Sunday evenings. Anyone building daily levels from `sess_ldn` should do the same.
- *Spec wording:* "Asia = session open (23:00 London) → 06:00". In the US/UK DST-mismatch weeks (117 sessions) the session opens at 22:00 London. I use the actual session open.
- *Engine property, not a bug:* the side stays armed across the daily break. So 1.0% of trades (all fills 22:00–23:45 London) have their `arm` bar in the previous NY session, and for them `leg`, `leg_bars` and the `leg` stop span the break. This is outside the focus window, but worth knowing for the stops agent.

## Evidence

### T1 — SPEC metrics, baseline vs DO touch (06–10, fixed/candle_b10)

| segment | n | /month | P≥0.5 | P≥1 | P≥1.5 | P≥2 | P≥3 | P≥4 | P≥5 | E@1R | E@1.5R | E@2R | E@3R | E@1R CI | E@2R CI | med maxR | med t_max (min) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| random walk 1/(1+x) | | | 0.667 | 0.500 | 0.400 | 0.333 | 0.250 | 0.200 | 0.167 | 0 | 0 | 0 | 0 | | | | |
| IS all | 3910 | 65.2 | 0.663 | 0.502 | 0.406 | 0.336 | 0.255 | 0.203 | 0.168 | +0.004 | +0.016 | +0.007 | +0.021 | [−0.03, +0.04] | [−0.04, +0.05] | 1.01 | 4 |
| IS ny DO touch | 702 | 11.7 | 0.685 | 0.546 | 0.432 | 0.375 | 0.298 | 0.232 | 0.195 | +0.091 | +0.079 | +0.124 | +0.191 | [+0.02, +0.17] | [+0.02, +0.24] | 1.15 | 5 |
| IS ldn DO touch | 704 | 11.7 | 0.669 | 0.533 | 0.419 | 0.358 | 0.288 | 0.239 | 0.203 | +0.065 | +0.048 | +0.074 | +0.153 | [−0.01, +0.14] | [−0.03, +0.19] | 1.12 | 5 |
| OOS all | 1319 | 63.9 | 0.668 | 0.496 | 0.404 | 0.350 | 0.259 | 0.208 | 0.167 | −0.008 | +0.010 | +0.048 | +0.037 | [−0.06, +0.04] | [−0.03, +0.12] | 0.98 | 5 |
| OOS ny DO touch | 163 | 7.9 | 0.699 | 0.509 | 0.399 | 0.362 | 0.301 | 0.239 | 0.160 | +0.018 | −0.003 | +0.086 | +0.202 | [−0.12, +0.16] | [−0.10, +0.29] | 1.05 | 5 |
| OOS ldn DO touch | 176 | 8.5 | 0.665 | 0.489 | 0.369 | 0.324 | 0.227 | 0.182 | 0.148 | −0.023 | −0.077 | −0.029 | −0.091 | [−0.17, +0.13] | [−0.22, +0.17] | 0.98 | 4 |

### T2 — family × interaction (IS 06–10, fixed/candle_b10, ny, W=20, k=0.10)

"views" counts positive diffs out of 8 cells: 4 views (fixed/trail × candle_b10/pivot) × long/short, each compared within its own direction. "years" counts positive diff@1R out of the 5 IS years. The ldn table is in `levels_interactions.csv`. It matches ny for the Asia range (same bars) and is close for weekly/monthly levels and prev-day touches (+0.077). It differs for the opens (touch +0.030, sweep −0.047) and for prev-day sweeps (+0.088).

| levels | interaction | n | P≥1 | P≥2 | E@1R [CI] | diff@1R [CI] | diff@2R | views +/8 | years +/5 |
|---|---|---|---|---|---|---|---|---|---|
| prevday | bounce | 80 | 0.512 | 0.288 | +0.025 [−0.21, +0.26] | +0.021 [−0.22, +0.26] | −0.148 | 4 | 3 |
| prevday | sweep | 200 | 0.590 | 0.420 | +0.180 [+0.04, +0.31] | +0.185 [+0.04, +0.32] | +0.267 | 7 | 5 |
| prevday | reclaim | 984 | 0.514 | 0.342 | +0.028 [−0.03, +0.09] | +0.032 [−0.04, +0.10] | +0.027 | 6 | 3 |
| prevday | touch | 1264 | 0.526 | 0.351 | +0.052 [+0.00, +0.11] | +0.070 [+0.00, +0.14] | +0.069 | 6 | 5 |
| prevweek | sweep | 69 | 0.420 | 0.290 | −0.159 [−0.38, +0.08] | −0.167 [−0.39, +0.07] | −0.140 | 2 | 1 |
| prevweek | reclaim | 432 | 0.486 | 0.299 | −0.028 [−0.12, +0.06] | −0.036 [−0.13, +0.06] | −0.125 | 3 | 2 |
| prevweek | touch | 538 | 0.487 | 0.305 | −0.026 [−0.11, +0.06] | −0.036 [−0.13, +0.05] | −0.108 | 4 | 2 |
| asia | sweep | 182 | 0.544 | 0.379 | +0.088 [−0.05, +0.23] | +0.087 [−0.06, +0.23] | +0.136 | 8 | 3 |
| asia | reclaim | 876 | 0.491 | 0.317 | −0.018 [−0.08, +0.05] | −0.029 [−0.10, +0.05] | −0.071 | 2 | 1 |
| asia | touch | 1116 | 0.501 | 0.328 | +0.002 [−0.05, +0.06] | −0.004 [−0.07, +0.06] | −0.033 | 3 | 3 |
| opens | sweep | 119 | 0.580 | 0.420 | +0.159 [−0.02, +0.34] | +0.160 [−0.03, +0.35] | +0.261 | 8 | 4 |
| opens | reclaim | 676 | 0.525 | 0.356 | +0.050 [−0.02, +0.12] | +0.055 [−0.02, +0.13] | +0.075 | 8 | 5 |
| opens | touch | 859 | 0.532 | 0.359 | +0.064 [+0.00, +0.13] | +0.076 [+0.00, +0.15] | +0.087 | 8 | 5 |
| prevmonth | reclaim | 105 | 0.467 | 0.343 | −0.067 [−0.26, +0.13] | −0.073 [−0.27, +0.13] | +0.022 | 4 | 1 |
| prevmonth | touch | 148 | 0.446 | 0.304 | −0.108 [−0.27, +0.06] | −0.117 [−0.28, +0.06] | −0.099 | 3 | 2 |
| any level | bounce | 100 | 0.500 | 0.310 | −0.001 [−0.19, +0.20] | −0.005 [−0.20, +0.20] | −0.080 | 4 | 2 |
| any level | sweep | 277 | 0.534 | 0.383 | +0.068 [−0.05, +0.18] | +0.069 [−0.05, +0.19] | +0.151 | 8 | 3 |
| any level | reclaim | 1881 | 0.512 | 0.339 | +0.025 [−0.02, +0.07] | +0.039 [−0.02, +0.10] | +0.020 | 5 | 4 |
| any level | touch | 2258 | 0.515 | 0.343 | +0.029 [−0.01, +0.07] | +0.058 [−0.00, +0.12] | +0.053 | 6 | 4 |

Rows with n < 100 are not ranked. prevday bounce (80) is shown above for completeness; prevweek bounce (37), asia bounce (58), opens bounce (64), and prevmonth bounce and sweep (11, 32) are omitted.

Per level (ny, touch, diff@1R with n): DO +0.105 (702), PDH +0.112 (256), PDC +0.072 (692), PDL +0.028 (194), ASH +0.016 (609), ASL −0.025 (513), PDO −0.021 (274), WO −0.009 (283), PWC −0.058 (309), PWO −0.102 (117), MO −0.078 (84). The full per-level table with bounce/sweep/reclaim/side is in `levels_interactions.csv`.

### T3 — sensitivity to window W (bars before `arm`) and tolerance k·ATR: touch diff@1R vs rest (n)

| conv | levels | W0 k.05 | W0 k.10 | W0 k.25 | W10 k.05 | W10 k.10 | W10 k.25 | W20 k.05 | W20 k.10 | W20 k.25 | W40 k.05 | W40 k.10 | W40 k.25 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ny | DO | +0.14 (421) | +0.11 (434) | +0.10 (468) | +0.09 (560) | +0.09 (577) | +0.10 (608) | +0.11 (687) | +0.11 (702) | +0.11 (732) | +0.08 (851) | +0.08 (871) | +0.09 (903) |
| ny | prevday | +0.06 | +0.05 | +0.06 | +0.07 | +0.07 | +0.07 | +0.08 | +0.07 | +0.08 | +0.08 | +0.07 | +0.08 |
| ny | asia | −0.02 | −0.03 | −0.03 | +0.01 | +0.01 | −0.00 | −0.00 | −0.00 | −0.01 | +0.01 | +0.01 | +0.01 |
| ny | prevweek | −0.03 | −0.02 | +0.01 | −0.03 | −0.04 | −0.02 | −0.05 | −0.04 | −0.02 | −0.06 | −0.05 | −0.05 |
| ny | prevmonth | −0.00 (86) | −0.00 | −0.02 | −0.13 | −0.13 | −0.15 | −0.11 | −0.12 | −0.14 | −0.14 | −0.14 | −0.15 (197) |
| ny | any | +0.04 (1584) | +0.04 | +0.04 | +0.06 | +0.06 | +0.06 | +0.06 | +0.06 | +0.06 | +0.10 | +0.10 | +0.09 (2571) |
| ldn | DO | +0.09 (404) | +0.10 | +0.10 | +0.11 | +0.10 | +0.09 | +0.08 | +0.07 | +0.06 | +0.08 | +0.07 | +0.07 (921) |

The table for every segment, interaction and setting is in `levels_interactions_grid.csv`.

### T4 — DO touch in every view, IS vs OOS (06–10)

| segment | period | view | n | E@1R [CI] | diff@1R [CI] | diff@2R | diff long (vs other longs) | diff short (vs other shorts) |
|---|---|---|---|---|---|---|---|---|
| ny DO touch | IS | fixed/candle_b10 | 702 | +0.091 [+0.02, +0.17] | +0.105 [+0.03, +0.18] | +0.142 | +0.093 | +0.117 |
| ny DO touch | IS | trail/candle_b10 | 1263 | +0.075 [+0.02, +0.13] | +0.079 [+0.02, +0.14] | +0.083 | +0.059 | +0.100 |
| ny DO touch | IS | fixed/pivot | 702 | +0.093 [+0.02, +0.17] | +0.092 [+0.01, +0.18] | +0.110 | +0.059 | +0.123 |
| ny DO touch | IS | trail/pivot | 1263 | +0.055 [−0.00, +0.12] | +0.034 [−0.03, +0.10] | +0.029 | +0.009 | +0.061 |
| ny DO touch | OOS | fixed/candle_b10 | 163 | +0.018 [−0.12, +0.16] | +0.031 [−0.12, +0.19] | +0.043 | +0.027 | +0.025 |
| ny DO touch | OOS | trail/candle_b10 | 294 | +0.068 [−0.04, +0.17] | +0.089 [−0.03, +0.20] | +0.078 | +0.066 | +0.110 |
| ny DO touch | OOS | fixed/pivot | 163 | +0.036 [−0.10, +0.18] | +0.040 [−0.11, +0.19] | +0.060 | +0.049 | +0.037 |
| ny DO touch | OOS | trail/pivot | 294 | +0.083 [−0.03, +0.19] | +0.071 [−0.05, +0.19] | +0.073 | +0.090 | +0.053 |
| ldn DO touch | IS | fixed/candle_b10 | 704 | +0.065 [−0.01, +0.14] | +0.074 [−0.01, +0.16] | +0.081 | +0.002 | +0.145 |
| ldn DO touch | OOS | fixed/candle_b10 | 176 | −0.023 [−0.17, +0.13] | −0.017 [−0.17, +0.14] | −0.089 | −0.036 | +0.003 |
| ldn DO touch | OOS | trail/pivot | 337 | +0.135 [+0.04, +0.24] | +0.133 [+0.02, +0.24] | +0.071 | +0.114 | +0.147 |
| ny DO touch, leg only (W=0) | IS | fixed/candle_b10 | 434 | +0.106 [+0.02, +0.20] | +0.114 [+0.01, +0.22] | +0.189 | +0.137 | +0.093 |
| ny DO touch, leg only (W=0) | OOS | fixed/candle_b10 | 97 | −0.031 [−0.22, +0.16] | −0.024 [−0.22, +0.16] | +0.003 | −0.002 | −0.067 |

DO touch diff@1R (n) by year and time window, fixed/candle_b10:

| segment | window | IS | 2020 | 2021 | 2022 | 2023 | 2024 | OOS | 2025 | 2026 |
|---|---|---|---|---|---|---|---|---|---|---|
| ny DO touch | 00–06 | −0.007 (1596) | −0.02 | +0.03 | +0.01 | +0.00 | −0.05 | +0.090 (501) | +0.08 | +0.11 |
| ny DO touch | 06–10 | +0.105 (702) | +0.06 | +0.05 | +0.16 | +0.13 | +0.13 | +0.031 (163) | +0.15 (103) | −0.17 (60) |
| ny DO touch | 10–24 | −0.024 (1773) | −0.09 | −0.04 | −0.04 | −0.01 | +0.07 | −0.082 (521) | −0.07 | −0.09 |

Controls (IS, ny, fixed/candle_b10, `levels_do_controls.csv`): E@1R is +0.091 when DO was touched (n=702), +0.003 when the signal is on the supportive side of DO but untouched (1416), and −0.028 when DO is on the opposing side (1792). Within quintiles of the pre-signal window range, the DO-touch vs rest E@1R is +0.02/+0.09, +0.07/−0.05, +0.15/−0.06, +0.14/−0.02, +0.07/−0.04.

### T5 — level stop vs candle_b10 / pivot / leg on the same trades (06–10, fixed)

| period | conv | trades | stop | n | risk ATR | risk $ | amb_fill | P≥1 | P≥2 | P≥3 | E@1R [CI] | E@2R [CI] |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| IS | ny | any interaction | candle_b10 | 2258 | 0.96 | 0.86 | 0.031 | 0.515 | 0.343 | 0.261 | +0.029 [−0.01, +0.07] | +0.029 [−0.03, +0.09] |
| IS | ny | any interaction | pivot | 2258 | 2.56 | 2.29 | 0.000 | 0.503 | 0.334 | 0.244 | +0.008 [−0.03, +0.05] | +0.024 [−0.04, +0.09] |
| IS | ny | any interaction | leg | 2258 | 2.22 | 2.02 | 0.002 | 0.508 | 0.338 | 0.241 | +0.018 [−0.02, +0.06] | +0.026 [−0.04, +0.09] |
| IS | ny | any interaction | **level** | 2258 | 1.86 | 1.64 | 0.015 | 0.497 | 0.323 | 0.241 | −0.006 [−0.05, +0.03] | −0.021 [−0.08, +0.04] |
| IS | ny | DO touch | candle_b10 | 702 | 0.94 | 0.82 | 0.033 | 0.546 | 0.375 | 0.298 | +0.091 [+0.02, +0.16] | +0.124 [+0.02, +0.23] |
| IS | ny | DO touch | **level (DO)** | 702 | 2.31 | 2.04 | 0.006 | 0.524 | 0.341 | 0.262 | +0.056 [−0.02, +0.13] | +0.043 [−0.06, +0.15] |
| IS | ldn | any interaction | candle_b10 | 2236 | 0.95 | 0.87 | 0.033 | 0.514 | 0.341 | 0.262 | +0.028 [−0.01, +0.07] | +0.023 [−0.04, +0.08] |
| IS | ldn | any interaction | **level** | 2236 | 1.93 | 1.74 | 0.012 | 0.492 | 0.319 | 0.240 | −0.016 [−0.06, +0.02] | −0.034 [−0.09, +0.03] |
| OOS | ny | any interaction | candle_b10 | 659 | 0.93 | 2.53 | 0.021 | 0.504 | 0.354 | 0.264 | +0.008 [−0.07, +0.08] | +0.061 [−0.05, +0.17] |
| OOS | ny | any interaction | **level** | 659 | 2.03 | 5.17 | 0.012 | 0.486 | 0.319 | 0.226 | −0.024 [−0.10, +0.05] | −0.034 [−0.14, +0.07] |
| OOS | ldn | any interaction | candle_b10 | 665 | 0.93 | 2.57 | 0.030 | 0.505 | 0.350 | 0.256 | +0.011 [−0.06, +0.09] | +0.051 [−0.06, +0.17] |
| OOS | ldn | any interaction | **level** | 665 | 2.03 | 5.28 | 0.012 | 0.499 | 0.323 | 0.238 | +0.003 [−0.07, +0.08] | −0.019 [−0.13, +0.10] |

Trail mode and the split by interaction type are in `levels_stops_oos.csv`. The pattern is the same: the level stop is never better than candle_b10, and with the level stop, reclaim trades are the weakest group (ny E@2R −0.044). The median candle_b10 stop is small in dollars, $0.86 IS and about $2.5 OOS.

### T6 — room to run (IS 06–10; D = distance from the fill to the nearest opposing level, in R)

| room (ny, fixed/candle_b10) | n | P≥0.5 | P≥1 | P≥2 | P≥3 | E@1R [CI] |
|---|---|---|---|---|---|---|
| < 0.5R | 545 | 0.666 | 0.506 | 0.349 | 0.264 | +0.013 [−0.07, +0.10] |
| 0.5–1R | 428 | 0.668 | 0.505 | 0.315 | 0.231 | +0.009 [−0.09, +0.11] |
| 1–2R | 724 | 0.695 | 0.518 | 0.338 | 0.264 | +0.036 [−0.03, +0.11] |
| 2–3R | 518 | 0.658 | 0.508 | 0.355 | 0.270 | +0.015 [−0.07, +0.10] |
| 3–5R | 650 | 0.655 | 0.491 | 0.342 | 0.257 | −0.018 [−0.10, +0.06] |
| > 5R | 1001 | 0.646 | 0.489 | 0.324 | 0.248 | −0.021 [−0.08, +0.05] |
| no level beyond | 44 | 0.636 | 0.568 | 0.295 | 0.204 | +0.136 [−0.13, +0.41] |

Stall/magnet test against 200 shuffles of the level distance (in ATR, re-expressed in each trade's R). "Reach" means within 0.10 ATR of the level; "pass" means 0.25 ATR beyond it.

| conv | view | n | P(reach) | null [95%] | P(pass given reach) | null [95%] |
|---|---|---|---|---|---|---|
| ny | fixed/candle_b10 | 3748 | 0.387 | 0.387 [0.378, 0.396] | 0.845 | 0.844 [0.824, 0.859] |
| ny | fixed/pivot | 3840 | 0.552 | 0.551 [0.543, 0.560] | 0.916 | 0.917 [0.906, 0.930] |
| ldn | fixed/candle_b10 | 3757 | 0.381 | 0.386 [0.377, 0.394] | 0.865 | 0.846 [0.828, 0.862] |
| ldn | fixed/pivot | 3840 | 0.552 | 0.552 [0.543, 0.561] | 0.925 | 0.918 [0.908, 0.929] |

Exits, ny fixed/candle_b10, on the n=3807 trades with a level beyond the entry: a TP 0.05 ATR before the level gives +0.005 [−0.07, +0.09]; TP 1R +0.002; TP 2R +0.004; TP min(level, 2R) +0.013. Room filters (keep room ≥ 0.5/1/2R) change E@1R by less than ±0.02. The distribution of where the max excursion ends relative to the level sits inside the shuffled-level 95% band in 119 of 120 bins (conv × view × 0.1-ATR bin), so there is no pile-up just short of the level (`levels_room_density.csv`).

### T7 — amb_fill guard (06–10; `levels_amb.csv`)

The engine scores a 1m fill bar that also touches the stop as −1R with max R 0 (`pess`). The timing agent's `amb_variant` (imported read-only) re-scores those trades two other ways. `mid` uses the bar's open→high→low→close path: up-close fill bars without a gap are dropped as unfilled, and the rest keep the excursion to the bar's high. `opt` drops every ambiguous fill. "amb seg / rest" is the ambiguous-fill share of the segment and of all other trades under the engine rule.

| period | view | segment | n | amb seg / rest | diff@1R pess [CI] | diff@1R mid [CI] | diff@1R opt |
|---|---|---|---|---|---|---|---|
| IS | fixed/candle_b10 | ny DO touch | 702 | 3.3% / 3.1% | +0.105 [+0.03, +0.18] | +0.110 [+0.04, +0.19] | +0.111 |
| IS | fixed/candle_b10 | ldn DO touch | 704 | 3.3% / 3.1% | +0.074 [−0.01, +0.16] | +0.070 [−0.02, +0.16] | +0.079 |
| IS | fixed/candle_b10 | ny prevday touch | 1264 | 2.9% / 3.2% | +0.070 [+0.00, +0.14] | +0.073 [+0.01, +0.14] | +0.068 |
| IS | fixed/candle_b10 | ldn prevday touch | 1268 | 3.1% / 3.1% | +0.077 [+0.01, +0.14] | +0.082 [+0.01, +0.15] | +0.080 |
| IS | fixed/candle_b10 | ny prevday sweep | 200 | 1.5% / 3.2% | +0.185 [+0.04, +0.32] | +0.176 [+0.03, +0.31] | +0.170 |
| IS | fixed/candle_b10 | ny opens touch | 859 | 3.0% / 3.1% | +0.076 [+0.00, +0.15] | +0.079 [+0.01, +0.15] | +0.077 |
| IS | fixed/candle_b10 | ny any touch | 2258 | 3.1% / 3.2% | +0.058 [−0.00, +0.12] | +0.060 [−0.00, +0.12] | +0.059 |
| IS | fixed/candle_b10 | all trades (E@1R, not diff) | 3910 | 3.1% | +0.004 | +0.025 | +0.037 |
| OOS | fixed/candle_b10 | ny DO touch | 163 | 2.5% / 2.8% | +0.031 [−0.12, +0.19] | +0.025 [−0.14, +0.18] | +0.028 |
| OOS | fixed/candle_b10 | ldn DO touch | 176 | 4.5% / 2.5% | −0.017 [−0.17, +0.14] | −0.024 [−0.19, +0.14] | +0.005 |
| OOS | fixed/candle_b10 | all trades (E@1R, not diff) | 1319 | 2.7% | −0.008 | +0.003 | +0.019 |
| IS | trail/candle_b10 | ny DO touch | 1263 | 3.9% / 5.2% | +0.079 [+0.02, +0.14] | +0.068 [+0.01, +0.13] | +0.068 |
| IS | trail/candle_b10 | ldn DO touch | 1292 | 4.5% / 5.1% | +0.073 [+0.01, +0.14] | +0.065 [+0.00, +0.13] | +0.070 |
| IS | trail/candle_b10 | ny prevday touch | 2312 | 3.9% / 5.5% | +0.054 [+0.01, +0.11] | +0.044 [−0.01, +0.10] | +0.040 |
| IS | trail/candle_b10 | ldn prevday touch | 2330 | 4.6% / 5.2% | +0.043 [−0.01, +0.09] | +0.041 [−0.01, +0.09] | +0.039 |
| IS | trail/candle_b10 | ny prevday sweep | 332 | 4.2% / 5.0% | +0.046 [−0.06, +0.16] | +0.036 [−0.07, +0.15] | +0.039 |
| IS | trail/candle_b10 | ny opens touch | 1590 | 4.0% / 5.3% | +0.067 [+0.01, +0.12] | +0.059 [+0.01, +0.12] | +0.056 |
| IS | trail/candle_b10 | ny any touch | 4142 | 4.5% / 5.7% | +0.028 [−0.02, +0.08] | +0.020 [−0.03, +0.07] | +0.015 |
| IS | trail/candle_b10 | all trades (E@1R, not diff) | 7054 | 5.0% | +0.010 | +0.049 | +0.063 |
| OOS | trail/candle_b10 | ny DO touch | 294 | 4.8% / 5.1% | +0.089 [−0.03, +0.20] | +0.092 [−0.02, +0.20] | +0.090 |
| OOS | trail/candle_b10 | ldn DO touch | 337 | 6.5% / 4.8% | +0.009 [−0.09, +0.11] | +0.015 [−0.09, +0.12] | +0.029 |
| OOS | trail/candle_b10 | all trades (E@1R, not diff) | 2411 | 5.0% | −0.010 | +0.024 | +0.042 |
| IS | fixed/pivot | ny DO touch | 702 | 0.1% / 0.0% | +0.092 [+0.01, +0.18] | +0.092 [+0.01, +0.18] | +0.093 |
| IS | fixed/pivot | ldn DO touch | 704 | 0.1% / 0.0% | +0.034 [−0.05, +0.12] | +0.033 [−0.05, +0.12] | +0.035 |
| IS | fixed/pivot | ny prevday touch | 1264 | 0.0% / 0.1% | +0.004 [−0.07, +0.07] | +0.003 [−0.07, +0.07] | +0.003 |
| IS | fixed/pivot | ldn prevday touch | 1268 | 0.0% / 0.1% | −0.025 [−0.10, +0.05] | −0.025 [−0.10, +0.05] | −0.025 |
| IS | fixed/pivot | ny prevday sweep | 200 | 0.0% / 0.1% | +0.168 [+0.02, +0.30] | +0.167 [+0.02, +0.30] | +0.167 |
| IS | fixed/pivot | ny opens touch | 859 | 0.1% / 0.0% | +0.090 [+0.01, +0.16] | +0.090 [+0.01, +0.16] | +0.091 |
| IS | fixed/pivot | ny any touch | 2258 | 0.0% / 0.1% | −0.021 [−0.09, +0.04] | −0.021 [−0.09, +0.04] | −0.021 |
| IS | fixed/pivot | all trades (E@1R, not diff) | 3910 | 0.1% | +0.017 | +0.017 | +0.018 |
| OOS | fixed/pivot | ny DO touch | 163 | 0.6% / 0.1% | +0.040 [−0.11, +0.19] | +0.040 [−0.11, +0.19] | +0.046 |
| OOS | fixed/pivot | ldn DO touch | 176 | 0.6% / 0.1% | +0.123 [−0.03, +0.26] | +0.123 [−0.03, +0.26] | +0.128 |
| OOS | fixed/pivot | all trades (E@1R, not diff) | 1319 | 0.1% | +0.001 | +0.001 | +0.003 |

The ambiguous-fill rule costs the whole candle_b10 baseline about 0.02–0.05R (E@1R +0.004 → +0.037 fixed, +0.010 → +0.063 trail), but it barely moves the level differences. It hits DO-touch trades as often as the rest in fixed mode. In trail mode DO touches have fewer ambiguous fills, which explains about 0.01 of their +0.079. The prev-day family result is not an amb artefact, but it disappears on the pivot stop (+0.004 ny, −0.025 ldn), so it is a candle-stop effect rather than a level effect.

Q4 (level stop vs candle_b10 on the same any-interaction trades, fixed) under each treatment:

| period | conv | stop | variant | n | E@1R [CI] | E@2R [CI] |
|---|---|---|---|---|---|---|
| IS | ny | candle_b10 | pess | 2258 | +0.029 [−0.01, +0.07] | +0.029 [−0.03, +0.09] |
| IS | ny | candle_b10 | mid | 2216 | +0.050 [+0.01, +0.09] | +0.049 [−0.01, +0.11] |
| IS | ny | candle_b10 | opt | 2189 | +0.061 [+0.02, +0.10] | +0.062 [+0.00, +0.12] |
| IS | ny | level | pess | 2258 | −0.006 [−0.05, +0.03] | −0.021 [−0.08, +0.04] |
| IS | ny | level | mid | 2241 | +0.003 [−0.04, +0.04] | −0.012 [−0.07, +0.05] |
| IS | ny | level | opt | 2225 | +0.009 [−0.03, +0.05] | −0.006 [−0.07, +0.05] |
| OOS | ny | candle_b10 | pess | 659 | +0.008 [−0.07, +0.08] | +0.061 [−0.05, +0.17] |
| OOS | ny | candle_b10 | mid | 655 | +0.014 [−0.06, +0.09] | +0.067 [−0.04, +0.18] |
| OOS | ny | candle_b10 | opt | 645 | +0.029 [−0.04, +0.10] | +0.084 [−0.02, +0.20] |
| OOS | ny | level | pess | 659 | −0.024 [−0.10, +0.05] | −0.034 [−0.14, +0.07] |
| OOS | ny | level | mid | 654 | −0.017 [−0.10, +0.06] | −0.026 [−0.14, +0.08] |
| OOS | ny | level | opt | 651 | −0.012 [−0.09, +0.07] | −0.022 [−0.13, +0.09] |
| IS | ldn | candle_b10 | pess | 2236 | +0.028 [−0.01, +0.07] | +0.023 [−0.04, +0.08] |
| IS | ldn | candle_b10 | mid | 2193 | +0.050 [+0.01, +0.09] | +0.043 [−0.02, +0.10] |
| IS | ldn | candle_b10 | opt | 2163 | +0.062 [+0.02, +0.10] | +0.058 [−0.00, +0.12] |
| IS | ldn | level | pess | 2236 | −0.016 [−0.06, +0.02] | −0.034 [−0.09, +0.03] |
| IS | ldn | level | mid | 2225 | −0.010 [−0.05, +0.03] | −0.028 [−0.09, +0.03] |
| IS | ldn | level | opt | 2209 | −0.004 [−0.05, +0.04] | −0.022 [−0.09, +0.04] |
| OOS | ldn | candle_b10 | pess | 665 | +0.011 [−0.06, +0.09] | +0.051 [−0.06, +0.17] |
| OOS | ldn | candle_b10 | mid | 658 | +0.021 [−0.05, +0.10] | +0.062 [−0.05, +0.18] |
| OOS | ldn | candle_b10 | opt | 645 | +0.042 [−0.03, +0.13] | +0.084 [−0.03, +0.21] |
| OOS | ldn | level | pess | 665 | +0.003 [−0.07, +0.08] | −0.019 [−0.13, +0.10] |
| OOS | ldn | level | mid | 662 | +0.008 [−0.07, +0.09] | −0.015 [−0.12, +0.10] |
| OOS | ldn | level | opt | 657 | +0.016 [−0.07, +0.09] | −0.007 [−0.12, +0.11] |

## Feature table — `features/levels.pkl`

The table is indexed by `trade_id` and covers all 109,297 trades (every mode and direction), with 186 columns. `<c>` ∈ {`ny`, `ldn`}, and `<LV>` is one of the 16 levels: PDH PDL PDO PDC PWH PWL PWO PWC DO WO MO ASH ASL PMH PML PMC. Families: `prevday` = PDH PDL PDO PDC; `prevweek` = PWH PWL PWO PWC; `asia` = ASH ASL; `opens` = DO WO MO; `prevmonth` = PMH PML PMC. "Supportive side" means the level is at or below the signal close for a long, or at or above it for a short. The primed quantities (low′, close′, L′) are mirrored for shorts: a short's lows are the negated highs.

| column | type | meaning |
|---|---|---|
| `lvl_<c>_<LV>` | category `na/opp/none/bounce/sweep/reclaim` | interaction with that level, default window W=20 and tolerance k=0.10 (definitions below) |
| `lvl_<c>_<LV>_dist_atr` | float32 | dir·(sig_c − L)/atr_sig. Positive means the level is on the supportive side; NaN when `na` |
| `lvl_<c>_<LV>_lowx_atr` | float32 | (lowest low′ in the default window − L′)/ATR, where low′ is the low for a long and the high for a short. NaN when `na`/`opp`/empty window |
| `lvl_<c>_<LV>_closex_atr` | float32 | same for the lowest close′. **Re-derive any tolerance k:** reclaim if closex < −k, else sweep if lowx < −k, else bounce if lowx ≤ k, else none. Verified to reproduce the stored categories exactly |
| `lvl_<c>_any` | category | strongest interaction across the 16 levels: reclaim > sweep > bounce > none (`na` only if no level is known) |
| `lvl_<c>_any_bounce` / `_any_sweep` / `_any_reclaim` | bool | at least one level had that interaction |
| `lvl_<c>_count` | int8 | number of levels with bounce/sweep/reclaim |
| `lvl_<c>_fam_<family>` | category | strongest interaction within the family (`na` if all its levels are unknown) |
| `lvl_<c>_near` | category (level name or '') | the nearest interacted level, i.e. the highest one for a long |
| `lvl_<c>_near_int`, `lvl_<c>_near_dist_atr` | category, float32 | that level's interaction and `dist_atr` |
| `lvl_<c>_lstop_px` | float64 | level stop (real price) = near level ∓ (tol + 0.10·ATR) = ∓ 0.20·ATR. NaN if no interaction |
| `lvl_<c>_lstop_risk_atr` | float32 | (entry_level − level stop)/ATR in the trade direction |
| `lvl_<c>_room_lvl` | category | nearest known level strictly beyond `entry_level` (above it for a long) |
| `lvl_<c>_room_atr` | float32 | its distance from `entry_level` in ATR (NaN if none) |
| `lvl_<c>_room_R` | float32 | the same in R of the candle_b10 stop at the signal: (L′ − entry′)/(entry′ − (low′_sig − 0.1·ATR)) |
| `lvl_<c>_any_w<W>_k<kkk>` | category | `lvl_<c>_any` for W ∈ {0, 10, 20, 40} and k ∈ {0.05, 0.10, 0.25}, with kkk = 005/010/025. w20_k010 is `lvl_<c>_any` itself; W=0 means the pullback leg only (arm → sig) |

Supporting caches, regenerated by the scripts: `agents/levels/cache/codes_<c>.npz` holds the per-level codes for every W × k; `lstop_<c>.pkl` holds the simulated level-stop outcomes.

### Level definitions and how lookahead is avoided

A value attached to a signal is the one known at the signal candle's close. Interactions only count on 3m bars from `int_from` through `sig`: these bars come after the level became final and exclude the bars that form it.

| level | ny | ldn | value known from | interactions counted from |
|---|---|---|---|---|
| PDH/PDL/PDO/PDC | previous NY session's high/low/open/close | previous London day. Sunday evening and the 9 holiday stub hours are folded forward; PDO is that day's 00:00 open | first bar of the current day | same bar |
| PWH/PWL/PWO/PWC | previous week (Mon–Fri sessions) | previous week (Monday onwards; PWO is the Monday 00:00 open) | first bar of the current week | same |
| PMH/PML/PMC | previous month (by session date) | previous calendar month (of the folded day) | first bar of the current month | same |
| DO / WO / MO | open of the first 1m bar of the session / week / month (23:00 London, or 22:00 in mismatch weeks) | open of the first bar at/after 00:00 London of the day / the week's first day / the month's first day | that bar's open | the next 3m bar (the defining bar's low trivially touches its own open) |
| ASH/ASL | high/low of the NY session's bars from its open to 05:59 London (same in both conventions) | same | close of the 3m bar ending at 06:00 | the 06:00 bar |

**Interaction definitions (long; shorts mirrored).** The window is the 3m bars from max(arm − W, int_from) to sig, with tol = k·atr_sig. A level with L > sig_c is `opp`. Otherwise:
- **reclaim:** some window close < L − tol.
- **sweep:** not a reclaim, and some window low < L − tol.
- **bounce:** neither of the above, and some window low ≤ L + tol.
- **none:** none of the above.

These are the lead's definitions, made mutually exclusive in this order.

In terms of the window's range, these mean:
- a bounce is "the window's lowest low is within ±tol of L";
- a sweep is "L lies in the wick zone below the lowest close";
- a reclaim is "L lies between the lowest window close and the signal close".

That last one is why reclaims dominate at W=20. Moving the window start to arm (W=0, "the pullback itself hit the level") was the only refinement I tested; it was decided on IS and is reported above. It did not survive OOS.

**One fix made on IS logic, not results:** a signal on the 05:57 bar closes at 06:00, when the Asia range is final. Such signals see ASH/ASL, and no bar can interact with them yet. This affected 268 trades.

## Reproduce

```
cd agents/levels
python build_features.py          # features/levels.pkl + cache/codes_*.npz           (~10 s)
python verify_levels.py           # naive re-implementation check, expect 0 mismatches (~2 min)
python analyze_interactions.py    # reports/levels_interactions.csv (W=20, k=0.10)
python analyze_interactions.py --grid        # reports/levels_interactions_grid.csv
python analyze_candidates.py --oos           # reports/levels_candidates_oos.csv, levels_do_controls.csv
python level_stops.py --force --oos          # reports/levels_stops_oos.csv (simulate_outcomes)
python room.py                               # reports/levels_room.csv, levels_room_density.csv
python amb_check.py                          # reports/levels_amb.csv (amb_fill guard, uses agents/timing/evalkit.py read-only)
python report_tables.py                      # markdown tables used above
```

`levels_candidates.csv` and `levels_stops.csv` are the IS-only runs of the same scripts; the `_oos` files are supersets of them.
