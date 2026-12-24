# Timing: time of day, volatility regime, chart timeframe (agent `timing`)

Gross R throughout (no spread). IS = fills 2020-01-02 → 2024-12-31, OOS = 2025-01-01 → 2026-09-21 (OOS shown only for what was taken forward, plus the trader's own pre-stated 06:00–10:00 hypothesis). Default view: `fixed` entry, `candle_b10` stop, TP at eod; checked on `pivot` and `trail`. 95% CIs: bootstrap by NY session (2,000 Poisson-weighted resamples; differences are paired on the same resampled days). Random-walk benchmark P(max R ≥ x) = 1/(1+x) → 66.7 / 50 / 40 / 33.3 / 25 / 20 / 16.7% at 0.5 / 1 / 1.5 / 2 / 3 / 4 / 5R, expectancy 0. Fill time = London clock of the 1m fill bar.

## The answer

1. **06:00–10:00 London is not where this setup works better: there it behaves like a random walk, as it does all day.** IS: n = 3,910 fixed fills (65/month), P(≥1R) 50.2%, P(≥2R) 33.6%, P(≥3R) 25.5%; expectancy at TP 1R +0.004 [−0.027, +0.035] vs the rest of the day −0.015 [−0.050, +0.018]. OOS (a genuine test, since the window was stated before we looked): n = 1,319, −0.008 [−0.060, +0.042]; vs the rest of the day −0.013 [−0.071, +0.047]. Same with the pivot stop (IS +0.017, OOS +0.001) and with trail/next entries.
2. **No 30-minute slot, window, weekday or year stands out beyond noise.** The spread between slot expectancies is what sampling noise alone produces (Cochran's Q/df 0.69–1.25, p 0.12–0.94 at TP 1R across the six mode/stop views), and the slot ranking of 2020–22 does not repeat in 2023–24 (Spearman −0.185 to +0.130, all p ≥ 0.19). The slots that look good or bad in the tables (e.g. 07:00/08:00 up, 06:30 down) are the expected handful out of 46.
3. **The setup does not need expanding volatility.** Neither the 3m ATR relative to its usual level for that time of day, nor the session's range so far, nor the Asia range shows a monotonic effect. The one consistent IS pattern pointed the other way (ATR *contracting* over the last hour beat *expanding* by +0.051 [+0.019, +0.084], same sign on all four views). I took it forward and **it failed OOS: +0.001 [−0.056, +0.057]**. Don't filter on volatility.
4. **Chart timeframe barely matters where it can be measured.** 3m with a 9 EMA ≈ 3m with a 10 EMA (nearly the same trades; all-day difference +0.001R, 06:00–10:00 +0.011 [+0.002, +0.020], i.e. about a hundredth of an R). 5m ≈ 3m (06:00–10:00: +0.026 [−0.019, +0.071]). The **1m chart with the candle stop cannot be judged from 1m data**: 20% of its fills are ambiguous inside one 1m bar, so its 06:00–10:00 expectancy lies anywhere from −0.040R (engine rule) to +0.204R (ambiguous fills dropped), path heuristic +0.100R. Its median stop is $0.45, about one spread. With the pivot stop the 1m chart was the only variant positive both IS and OOS (06:00–10:00: +0.039R IS, +0.036 [+0.010, +0.062] OOS; all day +0.032 / +0.016R, longs and shorts alike), but its edge over the 3m chart is not significant OOS (+0.014 [−0.009, +0.038]), and it is thin in gross R.
5. **Entry mode doesn't interact with time.** fixed ≈ next ≈ trail in every window; in 06:00–10:00 trail − fixed = +0.005 [−0.015, +0.026] (candle_b10) and +0.010 [−0.011, +0.030] (pivot). Trail simply gives ~1.8× the fills.
6. **Exit timing, the useful part: this setup pays quickly or not at all.** With the candle_b10 stop, trades that reach 1R get there in a median 4 min (90% within 17), 2R in 11 min (90% within 40), 3R in 20 min (90% within 71). 97% of eventual 1R hits happen within 30 min, 96% of 2R hits within 60 min and 96% of 3R hits within 120 min. That holds in every window, and in every single 30-min slot at least 88% of 1R hits come within 30 min (the slowest slot is the 23:00 session open). The pivot stop is ~5× slower (median 25 / 58 / 97 min to 1 / 2 / 3R; 91% of 1R and 74% of 2R hits within 120 min). A time stop at 60 min (candle_b10) or 240 min (pivot) leaves the expectancy unchanged (all-day TP 2R, candle_b10: IS +0.019 vs +0.017 holding to eod; OOS +0.020 vs +0.019). So with the candle stop, a trade that has not reached its target after an hour can be closed at no cost in expectancy.

**Engine caveat that is bigger than any timing effect.** Under the conservative intrabar rule, a fill bar that also reaches the stop counts as −1R with max R 0. That costs the candle-type stops a lot. All-day, fixed/candle_b10 is +0.017 under the rule and +0.038 under the path heuristic; trail/candle_b10 is +0.009 vs +0.046. On the 1m chart the gap is 0.14–0.24R. The share of ambiguous fills also varies by slot (0.7%–7.5% of candle_b10 fills). Every conclusion above holds under all three treatments (engine / O-H-L-C path heuristic / ambiguous dropped; see `evalkit.amb_variant`). Pivot stops are almost unaffected (≤0.2% ambiguous).

## Evidence

### 1. Headline: all fills vs 06:00–10:00, IS and OOS

| view | fills | period | n | /month | ≥0.5R | ≥1R | ≥1.5R | ≥2R | ≥3R | ≥4R | ≥5R | exp TP1 [CI] | exp TP2 [CI] | med max R | med t_max (min) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| random walk |  |  |  |  | 66.7% | 50.0% | 40.0% | 33.3% | 25.0% | 20.0% | 16.7% | 0 | 0 |  |  |
| fixed/candle_b10 | all fills | IS 2020-24 | 22,291 | 372 | 66.8% | 50.7% | 40.3% | 33.4% | 24.8% | 19.2% | 15.3% | +0.017 [+0.004, +0.030] | +0.017 [−0.000, +0.035] | 1.03 | 5 |
| fixed/candle_b10 | all fills | OOS 2025-26 | 7,700 | 373 | 66.2% | 49.8% | 40.0% | 33.5% | 24.6% | 19.3% | 15.6% | +0.002 [−0.019, +0.024] | +0.019 [−0.011, +0.050] | 0.99 | 5 |
| fixed/candle_b10 | 06:00–10:00 | IS 2020-24 | 3,910 | 65 | 66.3% | 50.2% | 40.6% | 33.6% | 25.5% | 20.3% | 16.8% | +0.004 [−0.027, +0.035] | +0.007 [−0.037, +0.054] | 1.01 | 4 |
| fixed/candle_b10 | 06:00–10:00 | OOS 2025-26 | 1,319 | 64 | 66.8% | 49.6% | 40.4% | 34.9% | 25.9% | 20.8% | 16.7% | −0.008 [−0.060, +0.042] | +0.049 [−0.030, +0.131] | 0.98 | 5 |
| fixed/pivot | all fills | IS 2020-24 | 22,291 | 372 | 65.7% | 47.6% | 36.2% | 28.8% | 20.0% | 14.5% | 11.3% | +0.017 [+0.004, +0.029] | +0.018 [−0.001, +0.037] | 0.91 | 26 |
| fixed/pivot | all fills | OOS 2025-26 | 7,700 | 373 | 65.2% | 47.3% | 36.2% | 28.6% | 19.8% | 14.5% | 11.1% | +0.002 [−0.020, +0.025] | −0.005 [−0.037, +0.029] | 0.89 | 26 |
| fixed/pivot | 06:00–10:00 | IS 2020-24 | 3,910 | 65 | 67.4% | 50.8% | 40.6% | 33.9% | 24.8% | 18.9% | 15.2% | +0.017 [−0.013, +0.048] | +0.030 [−0.016, +0.077] | 1.03 | 28 |
| fixed/pivot | 06:00–10:00 | OOS 2025-26 | 1,319 | 64 | 65.4% | 49.9% | 39.1% | 32.6% | 22.4% | 16.6% | 12.8% | +0.001 [−0.053, +0.051] | −0.015 [−0.095, +0.060] | 1.00 | 30 |

### 2. Named fill windows (IS)

| window (fill time) | n fixed | /month | ≥1R | ≥2R | ≥3R | fixed/b10 TP1 | fixed/b10 TP1 (path heuristic) | fixed/pivot TP1 | trail/b10 TP1 | trail/pivot TP1 | ambiguous |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Asia 22:00–06:00 | 6,836 | 114 | 51.1% | 34.3% | 25.6% | +0.022 [−0.001, +0.045] | +0.044 [+0.021, +0.067] | +0.018 [−0.005, +0.041] | +0.013 [−0.005, +0.030] | +0.017 [+0.001, +0.034] | 3.8% |
| **06:00–10:00** | 3,910 | 65 | 50.2% | 33.6% | 25.5% | +0.004 [−0.027, +0.035] | +0.025 [−0.006, +0.056] | +0.017 [−0.013, +0.048] | +0.010 [−0.014, +0.035] | +0.027 [+0.004, +0.051] | 3.1% |
| 10:00–13:00 | 3,037 | 51 | 51.2% | 33.7% | 25.2% | +0.023 [−0.013, +0.060] | +0.041 [+0.004, +0.078] | −0.000 [−0.036, +0.037] | −0.013 [−0.040, +0.015] | −0.023 [−0.050, +0.005] | 3.2% |
| 13:00–17:00 (NY overlap) | 3,837 | 64 | 50.7% | 33.8% | 25.5% | +0.016 [−0.016, +0.048] | +0.042 [+0.009, +0.075] | +0.029 [+0.000, +0.060] | +0.009 [−0.015, +0.031] | +0.027 [+0.006, +0.049] | 4.0% |
| 17:00–22:00 | 4,671 | 78 | 50.0% | 31.5% | 22.0% | +0.018 [−0.010, +0.047] | +0.035 [+0.006, +0.065] | +0.015 [−0.010, +0.041] | +0.014 [−0.006, +0.035] | +0.007 [−0.010, +0.026] | 2.7% |
| All day | 22,291 | 372 | 50.7% | 33.4% | 24.8% | +0.017 [+0.004, +0.030] | +0.038 [+0.025, +0.052] | +0.017 [+0.004, +0.029] | +0.009 [−0.001, +0.018] | +0.013 [+0.004, +0.023] | 3.4% |

Window minus the rest of the day, TP 1R (paired):

| window | fixed/b10 | fixed/pivot | trail/b10 | trail/pivot |
|---|---|---|---|---|
| Asia 22:00–06:00 | +0.007 [−0.020, +0.032] | +0.002 [−0.025, +0.029] | +0.007 [−0.014, +0.026] | +0.006 [−0.014, +0.027] |
| **06:00–10:00** | −0.015 [−0.050, +0.018] | +0.001 [−0.034, +0.034] | +0.002 [−0.026, +0.028] | +0.017 [−0.009, +0.042] |
| 10:00–13:00 | +0.007 [−0.034, +0.047] | −0.019 [−0.058, +0.021] | −0.025 [−0.053, +0.005] | −0.042 [−0.071, −0.011] |
| 13:00–17:00 (NY overlap) | −0.002 [−0.038, +0.034] | +0.015 [−0.019, +0.048] | +0.001 [−0.026, +0.025] | +0.017 [−0.006, +0.041] |
| 17:00–22:00 | +0.002 [−0.031, +0.034] | −0.002 [−0.030, +0.027] | +0.007 [−0.016, +0.033] | −0.007 [−0.028, +0.014] |

Late-day hit rates with the pivot stop are lower (e.g. P(≥2R) 16% at 17:00–22:00) only because the session ends before wide-stop trades resolve (median time left to eod: 146 min); the expectancy, which does not need a long horizon to be fair, is unchanged.

### 3. 30-minute slots in 06:00–10:00 (IS), expectancy at TP 1R

| slot | n fixed | ≥1R | ≥2R | fixed/b10 [CI] | fixed/b10 heuristic | fixed/pivot | trail/b10 | trail/pivot | next/b10 | ambiguous |
|---|---|---|---|---|---|---|---|---|---|---|
| 06:00 | 507 | 49.7% | 35.5% | −0.006 [−0.093, +0.078] | +0.012 | +0.069 | +0.051 | +0.074 | −0.047 | 2.0% |
| 06:30 | 487 | 46.8% | 31.4% | −0.064 [−0.158, +0.024] | −0.034 | −0.087 | −0.030 | −0.062 | −0.048 | 5.5% |
| 07:00 | 504 | 52.2% | 36.1% | +0.043 [−0.041, +0.126] | +0.069 | +0.069 | +0.064 | +0.059 | +0.056 | 4.4% |
| 07:30 | 458 | 50.0% | 31.7% | −0.000 [−0.090, +0.090] | +0.008 | +0.030 | −0.000 | +0.030 | +0.005 | 1.3% |
| 08:00 | 523 | 52.8% | 33.7% | +0.055 [−0.030, +0.143] | +0.082 | +0.040 | +0.020 | +0.040 | +0.069 | 3.4% |
| 08:30 | 480 | 50.0% | 31.7% | −0.000 [−0.088, +0.088] | +0.011 | −0.045 | +0.001 | +0.030 | −0.010 | 2.3% |
| 09:00 | 499 | 49.9% | 35.3% | −0.002 [−0.088, +0.088] | +0.018 | −0.008 | −0.051 | +0.001 | −0.003 | 3.0% |
| 09:30 | 452 | 50.2% | 33.0% | +0.004 [−0.084, +0.096] | +0.027 | +0.066 | +0.024 | +0.044 | +0.049 | 2.9% |

Are slots different at all? (all 46 slots with n ≥ 100; TP 1R and 2R)

| view | intrabar | TP | Cochran's Q/df | p (slots differ) | SD of slot exp | mean slot SE | Spearman 2020–22 vs 2023–24 | p (ranking persists) |
|---|---|---|---|---|---|---|---|---|
| fixed/candle_b10 | pess | 1 | 0.77 | 0.87 | 0.040 | 0.045 | −0.032 | 0.59 |
| fixed/candle_b10 | pess | 2 | 1.06 | 0.37 | 0.066 | 0.064 | +0.033 | 0.42 |
| fixed/pivot | pess | 1 | 1.17 | 0.21 | 0.048 | 0.044 | +0.046 | 0.38 |
| fixed/pivot | pess | 2 | 1.17 | 0.20 | 0.064 | 0.060 | −0.072 | 0.69 |
| trail/candle_b10 | pess | 1 | 1.03 | 0.42 | 0.035 | 0.034 | −0.009 | 0.52 |
| trail/candle_b10 | pess | 2 | 1.39 | 0.04 | 0.057 | 0.048 | +0.126 | 0.21 |
| trail/pivot | pess | 1 | 1.25 | 0.12 | 0.036 | 0.032 | +0.130 | 0.19 |
| trail/pivot | pess | 2 | 1.39 | 0.04 | 0.051 | 0.044 | +0.069 | 0.32 |
| next/candle_b10 | pess | 1 | 0.69 | 0.94 | 0.042 | 0.050 | −0.185 | 0.89 |
| next/candle_b10 | pess | 2 | 1.06 | 0.37 | 0.073 | 0.071 | +0.036 | 0.40 |
| next/pivot | pess | 1 | 1.17 | 0.21 | 0.052 | 0.048 | +0.022 | 0.44 |
| next/pivot | pess | 2 | 1.18 | 0.19 | 0.072 | 0.066 | +0.110 | 0.23 |
| fixed/candle_b10 | mid | 1 | 0.68 | 0.95 | 0.037 | 0.046 | −0.113 | 0.78 |
| fixed/candle_b10 | mid | 2 | 1.06 | 0.37 | 0.067 | 0.065 | +0.018 | 0.46 |
| trail/candle_b10 | mid | 1 | 0.91 | 0.65 | 0.033 | 0.034 | −0.145 | 0.85 |
| trail/candle_b10 | mid | 2 | 1.36 | 0.05 | 0.058 | 0.049 | +0.072 | 0.32 |

Q/df ≈ 1 and SD of slot expectancies ≈ their standard error mean the differences between slots are sampling noise; a ranking that doesn't persist across periods says the same.

### 4. Every 30-minute slot, whole day (IS)

| slot | n fixed | ≥1R | ≥2R | fixed/b10 TP1 [CI] | fixed/pivot TP1 | trail/pivot TP1 | ambiguous | median stop $ |
|---|---|---|---|---|---|---|---|---|
| 22:00 | 29 | 37.9% | 17.2% | −0.241 [−0.586, +0.111] | −0.169 | −0.088 | 3.5% | 0.72 |
| 22:30 | 32 | 37.5% | 25.0% | −0.251 [−0.587, +0.090] | −0.125 | −0.115 | 9.4% | 0.62 |
| 23:00 | 466 | 52.1% | 33.1% | +0.042 [−0.046, +0.133] | +0.006 | +0.009 | 3.2% | 0.61 |
| 23:30 | 468 | 51.7% | 34.2% | +0.033 [−0.052, +0.121] | +0.061 | +0.031 | 4.1% | 0.43 |
| 00:00 | 500 | 51.6% | 35.2% | +0.031 [−0.053, +0.114] | +0.040 | +0.006 | 4.0% | 0.50 |
| 00:30 | 486 | 54.5% | 38.5% | +0.090 [−0.001, +0.176] | +0.074 | +0.024 | 2.9% | 0.51 |
| 01:00 | 519 | 53.0% | 35.1% | +0.060 [−0.029, +0.143] | +0.025 | +0.038 | 5.6% | 0.71 |
| 01:30 | 493 | 51.1% | 35.3% | +0.022 [−0.066, +0.112] | +0.085 | +0.062 | 3.5% | 0.63 |
| 02:00 | 490 | 50.4% | 36.1% | +0.008 [−0.080, +0.099] | −0.043 | −0.021 | 7.5% | 0.80 |
| 02:30 | 531 | 47.1% | 32.0% | −0.058 [−0.142, +0.023] | +0.034 | +0.043 | 2.1% | 0.79 |
| 03:00 | 449 | 53.0% | 37.2% | +0.059 [−0.033, +0.152] | +0.060 | +0.060 | 2.5% | 0.72 |
| 03:30 | 474 | 51.5% | 35.6% | +0.029 [−0.066, +0.120] | +0.004 | +0.010 | 2.5% | 0.59 |
| 04:00 | 462 | 50.6% | 29.6% | +0.013 [−0.076, +0.099] | +0.043 | +0.039 | 4.1% | 0.56 |
| 04:30 | 466 | 51.3% | 32.4% | +0.025 [−0.063, +0.113] | −0.091 | −0.035 | 3.4% | 0.48 |
| 05:00 | 479 | 48.4% | 31.7% | −0.032 [−0.122, +0.057] | −0.040 | −0.007 | 3.1% | 0.48 |
| 05:30 | 492 | 51.4% | 35.2% | +0.028 [−0.058, +0.120] | +0.008 | −0.002 | 4.7% | 0.55 |
| 06:00 | 507 | 49.7% | 35.5% | −0.006 [−0.093, +0.078] | +0.069 | +0.074 | 2.0% | 0.64 |
| 06:30 | 487 | 46.8% | 31.4% | −0.064 [−0.158, +0.024] | −0.087 | −0.062 | 5.5% | 0.74 |
| 07:00 | 504 | 52.2% | 36.1% | +0.043 [−0.041, +0.126] | +0.069 | +0.059 | 4.4% | 0.88 |
| 07:30 | 458 | 50.0% | 31.7% | −0.000 [−0.090, +0.090] | +0.030 | +0.030 | 1.3% | 0.84 |
| 08:00 | 523 | 52.8% | 33.7% | +0.055 [−0.030, +0.143] | +0.040 | +0.040 | 3.4% | 1.00 |
| 08:30 | 480 | 50.0% | 31.7% | −0.000 [−0.088, +0.088] | −0.045 | +0.030 | 2.3% | 0.95 |
| 09:00 | 499 | 49.9% | 35.3% | −0.002 [−0.088, +0.088] | −0.008 | +0.001 | 3.0% | 0.93 |
| 09:30 | 452 | 50.2% | 33.0% | +0.004 [−0.084, +0.096] | +0.066 | +0.044 | 2.9% | 0.84 |
| 10:00 | 475 | 50.5% | 33.7% | +0.010 [−0.084, +0.103] | −0.011 | −0.027 | 2.9% | 0.81 |
| 10:30 | 471 | 51.4% | 33.3% | +0.028 [−0.062, +0.118] | +0.039 | −0.007 | 4.0% | 0.78 |
| 11:00 | 561 | 51.5% | 35.3% | +0.030 [−0.051, +0.114] | +0.009 | −0.033 | 2.5% | 0.77 |
| 11:30 | 490 | 52.2% | 33.7% | +0.045 [−0.039, +0.129] | −0.000 | +0.012 | 3.1% | 0.75 |
| 12:00 | 498 | 49.6% | 30.3% | −0.008 [−0.096, +0.077] | −0.053 | −0.047 | 3.8% | 0.89 |
| 12:30 | 542 | 51.7% | 35.2% | +0.033 [−0.054, +0.120] | +0.015 | −0.032 | 2.8% | 0.89 |
| 13:00 | 506 | 47.2% | 31.8% | −0.055 [−0.142, +0.032] | −0.067 | −0.009 | 7.3% | 1.23 |
| 13:30 | 514 | 49.4% | 36.0% | −0.012 [−0.101, +0.076] | +0.057 | +0.036 | 7.0% | 1.66 |
| 14:00 | 456 | 48.7% | 29.6% | −0.026 [−0.121, +0.066] | −0.008 | +0.004 | 4.0% | 1.49 |
| 14:30 | 525 | 47.6% | 32.0% | −0.048 [−0.132, +0.038] | +0.094 | +0.081 | 4.4% | 1.81 |
| 15:00 | 439 | 53.1% | 37.8% | +0.061 [−0.028, +0.153] | +0.075 | +0.036 | 3.9% | 1.72 |
| 15:30 | 447 | 54.4% | 34.4% | +0.089 [−0.003, +0.182] | +0.028 | −0.010 | 0.7% | 1.52 |
| 16:00 | 471 | 53.9% | 37.1% | +0.084 [−0.003, +0.175] | +0.086 | +0.086 | 2.3% | 1.31 |
| 16:30 | 479 | 52.6% | 31.5% | +0.052 [−0.038, +0.145] | −0.033 | −0.007 | 1.5% | 1.12 |
| 17:00 | 492 | 51.8% | 35.2% | +0.037 [−0.049, +0.130] | +0.018 | +0.026 | 2.2% | 0.90 |
| 17:30 | 456 | 51.3% | 35.8% | +0.028 [−0.059, +0.119] | +0.097 | +0.068 | 3.1% | 0.81 |
| 18:00 | 479 | 50.7% | 32.4% | +0.014 [−0.078, +0.104] | −0.019 | −0.007 | 1.7% | 0.84 |
| 18:30 | 485 | 51.5% | 34.8% | +0.030 [−0.057, +0.124] | +0.023 | −0.007 | 1.4% | 0.79 |
| 19:00 | 481 | 51.1% | 31.6% | +0.025 [−0.059, +0.112] | −0.027 | −0.019 | 2.9% | 0.72 |
| 19:30 | 502 | 55.2% | 35.7% | +0.109 [+0.021, +0.202] | +0.032 | +0.024 | 1.6% | 0.68 |
| 20:00 | 461 | 49.2% | 32.1% | −0.008 [−0.100, +0.080] | −0.001 | −0.019 | 1.9% | 0.63 |
| 20:30 | 471 | 47.8% | 28.0% | −0.025 [−0.115, +0.062] | −0.018 | −0.046 | 3.4% | 0.61 |
| 21:00 | 417 | 46.8% | 27.6% | −0.039 [−0.139, +0.060] | +0.056 | +0.030 | 4.1% | 0.48 |
| 21:30 | 427 | 42.6% | 20.4% | −0.003 [−0.087, +0.085] | −0.001 | +0.026 | 5.6% | 0.40 |

22:00–23:00 only trades in the US/UK DST-mismatch weeks (session open), hence n ≈ 30.

### 5. Day of week and year (IS; OOS years only for the baseline and the 06:00–10:00 test)

| day (NY session) | n all day | fixed/b10 all day | fixed/pivot all day | n 06–10 | fixed/b10 06–10 | fixed/pivot 06–10 |
|---|---|---|---|---|---|---|
| Mon | 4,452 | −0.010 [−0.036, +0.016] | +0.003 | 787 | −0.060 [−0.130, +0.010] | −0.034 |
| Tue | 4,464 | +0.050 [+0.018, +0.081] | +0.033 | 742 | +0.059 [−0.011, +0.125] | +0.062 |
| Wed | 4,452 | +0.028 [−0.000, +0.057] | +0.027 | 792 | +0.053 [−0.017, +0.124] | +0.051 |
| Thu | 4,566 | −0.007 [−0.036, +0.022] | −0.006 | 811 | −0.016 [−0.082, +0.054] | +0.028 |
| Fri | 4,357 | +0.027 [−0.003, +0.056] | +0.028 | 778 | −0.010 [−0.081, +0.060] | −0.021 |

Tuesday is the only weekday with a CI clear of zero, and only in fixed mode (same trades under both stops). In trail mode it is +0.016 [−0.007, +0.038] (b10) and +0.006 [−0.015, +0.028] (pivot). With 5 days × 4 views tested and no market reason for Tuesday, I treat it as chance and did not take it forward.

| year | n fixed | median stop $ (b10) | fixed/b10 all day | fixed/b10 06–10 | fixed/pivot all day | fixed/pivot 06–10 |
|---|---|---|---|---|---|---|
| 2020 | 4,590 | 0.92 | +0.022 [−0.009, +0.053] | +0.065 [−0.003, +0.133] | +0.036 | +0.059 |
| 2021 | 4,431 | 0.71 | −0.027 [−0.054, +0.001] | −0.083 [−0.155, −0.005] | +0.002 | −0.035 |
| 2022 | 4,496 | 0.78 | +0.022 [−0.006, +0.051] | −0.011 [−0.078, +0.060] | +0.010 | +0.015 |
| 2023 | 4,299 | 0.67 | +0.033 [+0.003, +0.063] | +0.039 [−0.020, +0.101] | +0.020 | +0.026 |
| 2024 | 4,475 | 0.96 | +0.036 [+0.008, +0.064] | +0.006 [−0.061, +0.075] | +0.015 | +0.016 |
| 2025 (OOS) | 4,458 | 1.89 | +0.005 [−0.023, +0.034] | +0.017 [−0.049, +0.085] | +0.004 | +0.030 |
| 2026 (OOS) | 3,242 | 3.57 | −0.003 [−0.034, +0.027] | −0.045 [−0.131, +0.036] | +0.000 | −0.041 |

No regime shift: the stop grew from ~$0.8 to ~$3.6 as gold rose, but in R the setup stays on the random-walk line every year (2021 was the weakest IS year).

### 6. Volatility regime (IS), expectancy at TP 1R

| feature | tercile | n fixed | fixed/b10 all day | fixed/pivot | trail/b10 | trail/pivot | n 06–10 | fixed/b10 06–10 |
|---|---|---|---|---|---|---|---|---|
| 3m ATR vs same time of day (20 sessions) | low (cuts 0.88 / 1.11) | 7,350 | +0.037 [+0.013, +0.062] | +0.028 | +0.021 | +0.021 | 1,266 | +0.036 [−0.019, +0.090] |
| 3m ATR vs same time of day (20 sessions) | mid (cuts 0.88 / 1.11) | 7,349 | +0.007 [−0.015, +0.031] | +0.000 | +0.002 | +0.004 | 1,351 | −0.001 [−0.054, +0.053] |
| 3m ATR vs same time of day (20 sessions) | high (cuts 0.88 / 1.11) | 7,349 | +0.006 [−0.018, +0.028] | +0.022 | −0.000 | +0.012 | 1,261 | −0.023 [−0.078, +0.031] |
| 3m ATR now vs 1 hour ago | contracting (cuts 0.86 / 1.08) | 7,430 | +0.046 [+0.024, +0.068] | +0.035 | +0.028 | +0.028 | 345 | +0.101 [−0.006, +0.215] |
| 3m ATR now vs 1 hour ago | flat (cuts 0.86 / 1.08) | 7,430 | +0.011 [−0.011, +0.034] | +0.003 | +0.001 | +0.002 | 1,367 | +0.014 [−0.039, +0.065] |
| 3m ATR now vs 1 hour ago | expanding (cuts 0.86 / 1.08) | 7,430 | −0.005 [−0.028, +0.018] | +0.012 | −0.003 | +0.010 | 2,198 | −0.017 [−0.057, +0.026] |
| session range so far vs usual | narrow (cuts 0.82 / 1.17) | 7,350 | +0.036 [+0.011, +0.058] | +0.036 | +0.018 | +0.023 | 1,244 | +0.064 [+0.010, +0.117] |
| session range so far vs usual | normal (cuts 0.82 / 1.17) | 7,349 | −0.005 [−0.028, +0.017] | −0.012 | −0.010 | −0.003 | 1,339 | −0.059 [−0.111, −0.008] |
| session range so far vs usual | wide (cuts 0.82 / 1.17) | 7,350 | +0.019 [−0.002, +0.042] | +0.025 | +0.015 | +0.017 | 1,295 | +0.011 [−0.043, +0.066] |
| Asia range vs usual (from 06:00) | quiet (cuts 0.83 / 1.19) | 5,119 | +0.026 [+0.001, +0.053] | +0.017 | −0.004 | +0.003 | 1,297 | +0.059 [+0.006, +0.111] |
| Asia range vs usual (from 06:00) | normal (cuts 0.83 / 1.19) | 5,099 | −0.013 [−0.041, +0.014] | −0.005 | +0.003 | +0.008 | 1,276 | −0.058 [−0.115, −0.004] |
| Asia range vs usual (from 06:00) | wide (cuts 0.83 / 1.19) | 5,099 | +0.027 [+0.000, +0.055] | +0.033 | +0.015 | +0.019 | 1,297 | +0.007 [−0.045, +0.060] |

Extreme terciles, paired difference at TP 1R, IS → OOS (the only volatility idea taken forward):

| view | fills | IS n contracting vs expanding | IS diff | OOS n | OOS diff |
|---|---|---|---|---|---|
| fixed/candle_b10 | all day | 7,430 vs 7,430 | +0.051 [+0.019, +0.084] | 2,395 vs 2,422 | +0.001 [−0.056, +0.057] |
| fixed/candle_b10 | 06:00–10:00 | 345 vs 2,198 | +0.118 [+0.003, +0.240] | 194 vs 524 | −0.135 [−0.288, +0.022] |
| fixed/pivot | all day | 7,430 vs 7,430 | +0.023 [−0.007, +0.052] | 2,395 vs 2,422 | −0.002 [−0.056, +0.055] |
| fixed/pivot | 06:00–10:00 | 345 vs 2,198 | +0.156 [+0.045, +0.278] | 194 vs 524 | +0.037 [−0.117, +0.192] |
| trail/candle_b10 | all day | 13,527 vs 13,428 | +0.030 [+0.006, +0.054] | 4,336 vs 4,355 | +0.009 [−0.035, +0.053] |
| trail/candle_b10 | 06:00–10:00 | 618 vs 3,989 | +0.089 [+0.005, +0.168] | 347 vs 962 | −0.105 [−0.225, +0.008] |
| trail/pivot | all day | 13,527 vs 13,428 | +0.018 [−0.004, +0.040] | 4,336 vs 4,355 | +0.004 [−0.037, +0.043] |
| trail/pivot | 06:00–10:00 | 618 vs 3,989 | +0.127 [+0.045, +0.211] | 347 vs 962 | +0.007 [−0.109, +0.129] |

The range-so-far and Asia-range terciles are U-shaped (middle tercile worst, both ends better). That has no market logic and is what noise across three bins looks like. Low-vs-high ATR and the range/Asia extremes never cleared their CIs consistently across views; see `reports/timing_vol_regime_diffs.csv` and `reports/timing_vol_deciles.csv` (deciles are not monotonic either).

### 7. Chart timeframe (IS, fixed entry), expectancy at TP 1R

| chart | stop | intrabar | n 06–10 | /month | ≥1R | ≥2R | 06–10 exp TP1 | all-day exp TP1 | ambiguous | median stop $ |
|---|---|---|---|---|---|---|---|---|---|---|
| 3m / 10 EMA (main) | candle_b10 | engine rule | 3,910 | 65 | 50.2% | 33.6% | +0.004 [−0.027, +0.035] | +0.017 [+0.004, +0.030] | 3.1% | 0.85 |
| 3m / 10 EMA (main) | candle_b10 | path heuristic | 3,838 | 64 | 51.2% | 34.2% | +0.025 [−0.006, +0.056] | +0.038 [+0.025, +0.052] | 1.3% | 0.85 |
| 3m / 10 EMA (main) | candle_b10 | ambiguous dropped | 3,788 | 63 | 51.8% | 34.7% | +0.037 [+0.006, +0.069] | +0.053 [+0.040, +0.067] | 0.0% | 0.86 |
| 3m / 10 EMA (main) | pivot | engine rule | 3,910 | 65 | 50.8% | 33.9% | +0.017 [−0.013, +0.048] | +0.017 [+0.004, +0.029] | 0.1% | 2.15 |
| 3m / 9 EMA (app chart) | candle_b10 | engine rule | 4,068 | 68 | 50.8% | 34.0% | +0.015 [−0.015, +0.046] | +0.018 [+0.005, +0.032] | 3.0% | 0.85 |
| 3m / 9 EMA (app chart) | candle_b10 | path heuristic | 3,997 | 67 | 51.7% | 34.5% | +0.035 [+0.004, +0.066] | +0.039 [+0.026, +0.052] | 1.3% | 0.85 |
| 3m / 9 EMA (app chart) | candle_b10 | ambiguous dropped | 3,944 | 66 | 52.4% | 35.0% | +0.047 [+0.017, +0.078] | +0.054 [+0.042, +0.067] | 0.0% | 0.86 |
| 3m / 9 EMA (app chart) | pivot | engine rule | 4,068 | 68 | 51.3% | 34.0% | +0.027 [−0.004, +0.057] | +0.018 [+0.006, +0.030] | 0.1% | 2.14 |
| 5m / 10 EMA | candle_b10 | engine rule | 2,328 | 39 | 51.5% | 34.2% | +0.031 [−0.008, +0.070] | +0.013 [−0.004, +0.031] | 1.9% | 1.11 |
| 5m / 10 EMA | candle_b10 | path heuristic | 2,305 | 38 | 52.1% | 34.5% | +0.041 [+0.002, +0.081] | +0.024 [+0.007, +0.042] | 0.9% | 1.12 |
| 5m / 10 EMA | candle_b10 | ambiguous dropped | 2,284 | 38 | 52.5% | 34.8% | +0.051 [+0.011, +0.091] | +0.034 [+0.017, +0.052] | 0.0% | 1.12 |
| 5m / 10 EMA | pivot | engine rule | 2,328 | 39 | 50.5% | 33.2% | +0.014 [−0.027, +0.056] | +0.008 [−0.007, +0.024] | 0.1% | 2.79 |
| 1m / 10 EMA | candle_b10 | engine rule | 13,828 | 230 | 48.0% | 33.2% | −0.040 [−0.057, −0.023] | −0.048 [−0.055, −0.041] | 20.3% | 0.45 |
| 1m / 10 EMA | candle_b10 | path heuristic | 12,198 | 203 | 55.0% | 37.7% | +0.100 [+0.081, +0.118] | +0.087 [+0.080, +0.095] | 9.6% | 0.46 |
| 1m / 10 EMA | candle_b10 | ambiguous dropped | 11,022 | 184 | 60.3% | 41.6% | +0.204 [+0.185, +0.223] | +0.193 [+0.185, +0.201] | 0.0% | 0.47 |
| 1m / 10 EMA | pivot | engine rule | 13,828 | 230 | 52.0% | 35.1% | +0.039 [+0.023, +0.056] | +0.032 [+0.025, +0.039] | 0.9% | 1.27 |

Paired difference vs the 3m/10 chart, TP 1R (IS):

| chart | stop | intrabar | 06:00–10:00 | all day |
|---|---|---|---|---|
| 3m9 | candle_b10 | pess | +0.011 [+0.002, +0.020] | +0.001 [−0.003, +0.004] |
| 3m9 | candle_b10 | mid | +0.010 [+0.001, +0.019] | +0.001 [−0.003, +0.004] |
| 3m9 | candle_b10 | opt | +0.010 [+0.001, +0.020] | +0.001 [−0.003, +0.004] |
| 3m9 | pivot | pess | +0.010 [+0.001, +0.018] | +0.001 [−0.002, +0.005] |
| 5m10 | candle_b10 | pess | +0.026 [−0.019, +0.071] | −0.004 [−0.024, +0.016] |
| 5m10 | candle_b10 | mid | +0.016 [−0.029, +0.062] | −0.014 [−0.034, +0.006] |
| 5m10 | candle_b10 | opt | +0.014 [−0.031, +0.060] | −0.020 [−0.040, +0.000] |
| 5m10 | pivot | pess | −0.003 [−0.047, +0.040] | −0.008 [−0.026, +0.009] |
| 1m10 | candle_b10 | pess | −0.044 [−0.079, −0.011] | −0.065 [−0.079, −0.051] |
| 1m10 | candle_b10 | mid | +0.075 [+0.040, +0.108] | +0.049 [+0.035, +0.064] |
| 1m10 | candle_b10 | opt | +0.168 [+0.132, +0.202] | +0.139 [+0.125, +0.154] |
| 1m10 | pivot | pess | +0.022 [−0.010, +0.053] | +0.015 [+0.002, +0.028] |

Per 30-minute slot in 06:00–10:00 (fixed, engine rule, TP 1R; n per slot ≈ 1,700 on 1m, 500 on 3m, 290 on 5m):

| slot | 3m10 b10 | 3m9 b10 | 5m10 b10 | 1m10 b10 | 3m10 pivot | 3m9 pivot | 5m10 pivot | 1m10 pivot |
|---|---|---|---|---|---|---|---|---|
| 06:00 | −0.006 | +0.004 | +0.194 | −0.032 | +0.069 | +0.074 | +0.024 | +0.062 |
| 06:30 | −0.064 | −0.032 | −0.003 | +0.018 | −0.087 | −0.062 | +0.003 | +0.039 |
| 07:00 | +0.043 | +0.046 | +0.056 | −0.043 | +0.069 | +0.084 | +0.083 | +0.070 |
| 07:30 | −0.000 | +0.024 | +0.017 | −0.087 | +0.030 | +0.044 | +0.031 | −0.009 |
| 08:00 | +0.055 | +0.035 | +0.024 | −0.057 | +0.040 | +0.032 | +0.091 | +0.018 |
| 08:30 | −0.000 | +0.002 | +0.030 | −0.036 | −0.045 | −0.029 | −0.070 | +0.074 |
| 09:00 | −0.002 | +0.006 | −0.117 | −0.056 | −0.008 | −0.000 | −0.135 | +0.035 |
| 09:30 | +0.004 | +0.035 | +0.043 | −0.029 | +0.066 | +0.073 | +0.086 | +0.023 |

OOS for the 1m chart with the pivot stop (the only chart variant taken forward):

| view | fills | IS n | IS exp TP1 | OOS n | OOS exp TP1 | OOS median stop $ | OOS 1m − 3m (paired) |
|---|---|---|---|---|---|---|---|
| 1m fixed/pivot | all day | 79,109 | +0.032 [+0.025, +0.039] | 27,989 | +0.016 [+0.005, +0.027] | 3.57 | +0.014 [−0.009, +0.038] |
| 1m fixed/pivot | 06:00–10:00 | 13,828 | +0.039 [+0.023, +0.056] | 4,831 | +0.036 [+0.010, +0.062] | 3.65 | +0.035 [−0.017, +0.091] |
| 1m trail/pivot | all day | 119,361 | +0.029 [+0.023, +0.035] | 41,811 | +0.015 [+0.006, +0.025] | 3.67 | +0.005 [−0.012, +0.022] |
| 1m trail/pivot | 06:00–10:00 | 20,944 | +0.037 [+0.024, +0.051] | 7,237 | +0.037 [+0.014, +0.059] | 3.74 | +0.016 [−0.022, +0.057] |

### 8. Entry mode by window (IS), expectancy at TP 1R

| window | fixed b10 | trail b10 | next b10 | trail−fixed b10 | fixed pivot | trail pivot | next pivot | trail−fixed pivot |
|---|---|---|---|---|---|---|---|---|
| **06:00–10:00** | +0.004 (65/mo) | +0.010 (118/mo) | +0.009 (54/mo) | +0.005 [−0.015, +0.026] | +0.017 (65/mo) | +0.027 (118/mo) | +0.021 (54/mo) | +0.010 [−0.011, +0.030] |
| Asia 22:00–06:00 | +0.022 (114/mo) | +0.013 (207/mo) | +0.018 (94/mo) | −0.009 [−0.025, +0.007] | +0.018 (114/mo) | +0.017 (207/mo) | +0.010 (94/mo) | −0.001 [−0.017, +0.015] |
| 10:00–13:00 | +0.023 (51/mo) | −0.013 (91/mo) | +0.024 (42/mo) | −0.036 [−0.060, −0.013] | −0.000 (51/mo) | −0.023 (91/mo) | −0.015 (42/mo) | −0.022 [−0.046, −0.000] |
| 13:00–17:00 (NY overlap) | +0.016 (64/mo) | +0.009 (117/mo) | +0.014 (54/mo) | −0.007 [−0.028, +0.015] | +0.029 (64/mo) | +0.027 (117/mo) | +0.030 (54/mo) | −0.002 [−0.021, +0.020] |
| 17:00–22:00 | +0.018 (78/mo) | +0.014 (141/mo) | +0.023 (65/mo) | −0.005 [−0.025, +0.015] | +0.015 (78/mo) | +0.007 (141/mo) | +0.021 (65/mo) | −0.008 [−0.024, +0.008] |
| All day | +0.017 (372/mo) | +0.009 (673/mo) | +0.018 (310/mo) | −0.009 [−0.018, −0.000] | +0.017 (372/mo) | +0.013 (673/mo) | +0.015 (310/mo) | −0.004 [−0.012, +0.006] |

Per-slot numbers for every mode are in `reports/timing_slots.csv` (views next/* and trail/*).

### 9. Exit timing: how long winners take (IS, fixed entry)

| stop | fills | t to 1R p50/p90 | t to 2R p50/p90 | t to 3R p50/p90 | 1R hits ≤30m | 2R hits ≤60m | 2R hits ≤120m | 3R hits ≤120m | max R reached by 30m | by 60m | by 120m | by 240m | t_max p50 if max ≥2R | t_stop p50 | min to eod p50 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| candle_b10 | **06:00–10:00** | 4 / 15 | 10 / 39 | 19 / 69 | 98% | 96% | 99% | 96% | 76% | 85% | 90% | 95% | 52 | 12 | 834 |
| candle_b10 | Asia 22:00–06:00 | 4 / 18 | 11 / 42 | 20 / 78 | 96% | 94% | 98% | 95% | 76% | 84% | 90% | 95% | 50 | 13 | 1,166 |
| candle_b10 | 10:00–13:00 | 4 / 17 | 10 / 37 | 20 / 65 | 97% | 97% | 100% | 98% | 78% | 87% | 94% | 99% | 44 | 12 | 624 |
| candle_b10 | 13:00–17:00 (NY overlap) | 4 / 17 | 11 / 40 | 20 / 73 | 97% | 96% | 99% | 96% | 78% | 88% | 94% | 98% | 60 | 10 | 420 |
| candle_b10 | 17:00–22:00 | 4 / 18 | 12 / 38 | 20 / 62 | 97% | 97% | 99% | 98% | 83% | 93% | 98% | 100% | 37 | 9 | 146 |
| candle_b10 | All day | 4 / 17 | 11 / 40 | 20 / 71 | 97% | 96% | 99% | 96% | 78% | 87% | 93% | 97% | 47 | 11 | 684 |
| pivot | **06:00–10:00** | 25 / 124 | 63 / 277 | 118 / 350 | 56% | 48% | 71% | 51% | 44% | 58% | 70% | 82% | 277 | 60 | 834 |
| pivot | Asia 22:00–06:00 | 28 / 138 | 72 / 294 | 123 / 442 | 53% | 45% | 68% | 49% | 42% | 56% | 69% | 80% | 291 | 66 | 1,166 |
| pivot | 10:00–13:00 | 25 / 96 | 55 / 163 | 87 / 202 | 57% | 53% | 79% | 64% | 46% | 62% | 78% | 95% | 156 | 52 | 624 |
| pivot | 13:00–17:00 (NY overlap) | 23 / 116 | 49 / 191 | 78 / 254 | 59% | 57% | 79% | 67% | 54% | 70% | 84% | 95% | 150 | 38 | 420 |
| pivot | 17:00–22:00 | 22 / 87 | 40 / 123 | 53 / 136 | 62% | 68% | 89% | 86% | 62% | 80% | 94% | 100% | 78 | 31 | 146 |
| pivot | All day | 25 / 115 | 58 / 232 | 97 / 340 | 57% | 52% | 74% | 58% | 49% | 64% | 77% | 88% | 181 | 51 | 684 |

Times in minutes from the fill, among trades that reached that R before the stop. "Max R reached by h" = mean of mfe_h / mfe_eod over trades with max R ≥ 1.

Per slot in 06:00–10:00 (all 48 slots in `reports/timing_exit.csv`):

| slot | b10: t 1R p50 / 2R p50 / 2R p90 | b10: 2R hits ≤60m | b10: max R by 60m | pivot: t 1R p50 / 2R p50 / 2R p90 | pivot: 2R hits ≤60m | pivot: max R by 60m |
|---|---|---|---|---|---|---|
| 06:00 | 3 / 9 / 30 | 97% | 88% | 20 / 45 / 124 | 67% | 68% |
| 06:30 | 4 / 8 / 25 | 99% | 86% | 21 / 51 / 160 | 56% | 59% |
| 07:00 | 3 / 10 / 40 | 95% | 83% | 21 / 64 / 302 | 46% | 60% |
| 07:30 | 4 / 8 / 31 | 97% | 89% | 26 / 61 / 314 | 49% | 60% |
| 08:00 | 4 / 10 / 40 | 97% | 85% | 26 / 66 / 311 | 45% | 57% |
| 08:30 | 4 / 13 / 47 | 96% | 83% | 33 / 99 / 298 | 39% | 54% |
| 09:00 | 4 / 11 / 47 | 94% | 81% | 30 / 82 / 284 | 41% | 51% |
| 09:30 | 4 / 11 / 50 | 95% | 82% | 30 / 78 / 255 | 40% | 55% |

Expectancy with a time stop (exit at TP or at h minutes, whichever first), IS, all day and 06:00–10:00:

| view | fills | time stop (min) | exp TP1 | exp TP2 [CI] | exp TP3 |
|---|---|---|---|---|---|
| fixed/candle_b10 | All day | 30 | +0.017 | +0.021 [+0.004, +0.038] | +0.025 |
| fixed/candle_b10 | All day | 60 | +0.017 | +0.019 [+0.002, +0.036] | +0.024 |
| fixed/candle_b10 | All day | 120 | +0.017 | +0.017 [−0.001, +0.035] | +0.022 |
| fixed/candle_b10 | All day | 240 | +0.017 | +0.017 [−0.000, +0.035] | +0.021 |
| fixed/candle_b10 | All day | eod | +0.017 | +0.017 [−0.000, +0.035] | +0.022 |
| fixed/candle_b10 | **06:00–10:00** | 30 | +0.008 | +0.008 [−0.033, +0.052] | +0.009 |
| fixed/candle_b10 | **06:00–10:00** | 60 | +0.004 | +0.007 [−0.035, +0.054] | +0.021 |
| fixed/candle_b10 | **06:00–10:00** | 120 | +0.004 | +0.009 [−0.034, +0.055] | +0.022 |
| fixed/candle_b10 | **06:00–10:00** | 240 | +0.004 | +0.007 [−0.037, +0.054] | +0.019 |
| fixed/candle_b10 | **06:00–10:00** | eod | +0.004 | +0.007 [−0.037, +0.054] | +0.021 |
| fixed/pivot | All day | 30 | +0.015 | +0.019 [+0.007, +0.031] | +0.023 |
| fixed/pivot | All day | 60 | +0.012 | +0.016 [+0.001, +0.030] | +0.016 |
| fixed/pivot | All day | 120 | +0.015 | +0.016 [−0.002, +0.033] | +0.016 |
| fixed/pivot | All day | 240 | +0.016 | +0.016 [−0.002, +0.035] | +0.023 |
| fixed/pivot | All day | eod | +0.017 | +0.018 [−0.001, +0.037] | +0.025 |
| fixed/pivot | **06:00–10:00** | 30 | +0.018 | +0.016 [−0.012, +0.045] | +0.024 |
| fixed/pivot | **06:00–10:00** | 60 | +0.026 | +0.032 [−0.004, +0.067] | +0.038 |
| fixed/pivot | **06:00–10:00** | 120 | +0.022 | +0.035 [−0.004, +0.076] | +0.041 |
| fixed/pivot | **06:00–10:00** | 240 | +0.018 | +0.026 [−0.017, +0.070] | +0.038 |
| fixed/pivot | **06:00–10:00** | eod | +0.017 | +0.030 [−0.016, +0.077] | +0.031 |

OOS of the time stops taken forward (all day):

| view | exit | period | n | exp TP1 | exp TP2 |
|---|---|---|---|---|---|
| fixed/candle_b10 | TP or 60-min time stop | IS 2020-24 | 22,291 | +0.017 [+0.004, +0.030] | +0.019 [+0.002, +0.036] |
| fixed/candle_b10 | TP or 60-min time stop | OOS 2025-26 | 7,700 | +0.002 [−0.019, +0.023] | +0.020 [−0.009, +0.051] |
| fixed/candle_b10 | TP or eod | IS 2020-24 | 22,291 | +0.017 [+0.004, +0.030] | +0.017 [−0.000, +0.035] |
| fixed/candle_b10 | TP or eod | OOS 2025-26 | 7,700 | +0.002 [−0.019, +0.024] | +0.019 [−0.011, +0.050] |
| fixed/pivot | TP or 240-min time stop | IS 2020-24 | 22,291 | +0.016 [+0.004, +0.029] | +0.016 [−0.002, +0.035] |
| fixed/pivot | TP or 240-min time stop | OOS 2025-26 | 7,700 | +0.004 [−0.018, +0.026] | +0.000 [−0.032, +0.033] |
| fixed/pivot | TP or eod | IS 2020-24 | 22,291 | +0.017 [+0.004, +0.029] | +0.018 [−0.001, +0.037] |
| fixed/pivot | TP or eod | OOS 2025-26 | 7,700 | +0.002 [−0.020, +0.025] | −0.005 [−0.037, +0.029] |
| trail/candle_b10 | TP or 60-min time stop | IS 2020-24 | 40,371 | +0.008 [−0.001, +0.018] | +0.013 [−0.000, +0.027] |
| trail/candle_b10 | TP or 60-min time stop | OOS 2025-26 | 13,835 | −0.002 [−0.018, +0.014] | +0.019 [−0.004, +0.042] |
| trail/candle_b10 | TP or eod | IS 2020-24 | 40,371 | +0.009 [−0.001, +0.018] | +0.011 [−0.002, +0.025] |
| trail/candle_b10 | TP or eod | OOS 2025-26 | 13,835 | −0.002 [−0.018, +0.014] | +0.019 [−0.005, +0.043] |
| trail/pivot | TP or 240-min time stop | IS 2020-24 | 40,371 | +0.013 [+0.004, +0.022] | +0.012 [−0.001, +0.026] |
| trail/pivot | TP or 240-min time stop | OOS 2025-26 | 13,835 | +0.010 [−0.005, +0.027] | +0.011 [−0.013, +0.035] |
| trail/pivot | TP or eod | IS 2020-24 | 40,371 | +0.013 [+0.004, +0.023] | +0.013 [−0.001, +0.028] |
| trail/pivot | TP or eod | OOS 2025-26 | 13,835 | +0.010 [−0.005, +0.026] | +0.013 [−0.011, +0.037] |

## Features: `features/timing.pkl`

Indexed by `trade_id`, one row for each of the 109,297 trades in `output/universe_3m_ema10.pkl` (all modes, both directions). Rebuild with `python agents/timing/build_features.py` (about 2 s).

| column | type | definition | known at |
|---|---|---|---|
| `time_fill_lon_min` | int | Fill minute of day, London clock (GMT/BST aware). | fill |
| `time_slot30 / time_slot60` | ordered cat | 30 / 60-min fill slot label (`06:30` = 06:30–06:59), categories in session order from 22:00. | fill |
| `time_window` | ordered cat | `asia_2200_0600` (includes 22:00–23:00, which trades only in DST-mismatch weeks as the session open), `ldn_0600_1000`, `ldn_1000_1300`, `ny_1300_1700`, `ny_1700_2200`. | fill |
| `time_in_focus` | bool | Fill in [06:00, 10:00) London. | fill |
| `time_ny_min` | int | Fill minute of day, New York clock (US data at 08:30 NY = 510). | fill |
| `time_mins_to_eod` | float | Minutes from the fill to the end of the NY session (outcome horizon). | fill; known from the calendar |
| `time_sig_close_lon_min / time_sig_slot30 / time_sig_in_focus` | int / cat / bool | Same, for the moment the signal candle closed and the order went live (focus = close in [06:00, 10:00)). | signal close |
| `time_dow` | ordered cat | Weekday of the NY trading session (Sunday-evening and 23:00+ fills belong to the next weekday). | calendar |
| `time_dow_ldn` | ordered cat | Weekday of the London calendar day, Sunday folded into Monday (`sess_ldn`). | calendar |
| `time_year / time_half` | int / cat | London calendar year / half-year (`2023H2`) of the fill. | calendar |
| `time_atr_base` | float | Median of the 3m ATR14 at the same 3m clock slot over the previous 20 NY sessions (≥10 present). | strictly earlier sessions |
| `time_vol_ratio` | float | 3m ATR14 at the signal bar ÷ time_atr_base (1 = usual for this time of day). | signal close + past sessions |
| `time_vol_regime` | ordered cat | Terciles of time_vol_ratio: low / mid / high. | cuts from IS fixed trades |
| `time_vol_chg_1h` | float | 3m ATR14 at the signal ÷ ATR14 20 bars (≈1 hour) earlier. | signal close |
| `time_vol_trend` | ordered cat | Terciles of time_vol_chg_1h: contracting / flat / expanding. | cuts from IS fixed trades |
| `time_atr_bp` | float | 3m ATR14 at the signal in basis points of price. | signal close |
| `time_tod_activity` | float | time_atr_base ÷ the median of that session's baselines over all slots (how active this clock time usually is). | strictly earlier sessions |
| `time_range_so_far` | float | High − low of the NY session from its open through the signal bar ($). | signal close |
| `time_range_so_far_ratio` | float | time_range_so_far ÷ median range-so-far at the same 3m slot over the previous 20 sessions. | signal close + past sessions |
| `time_range_regime` | ordered cat | Terciles of time_range_so_far_ratio: narrow / normal / wide. | cuts from IS fixed trades |
| `time_range_so_far_atr` | float | time_range_so_far ÷ 3m ATR14 at the signal. | signal close |
| `time_asia_range_ratio` | float | Asia range (session open → 06:00 London) ÷ its median over the previous 20 sessions; NaN when the signal closed before 06:00. | known from 06:00 |
| `time_asia_regime` | ordered cat | Terciles of time_asia_range_ratio: quiet / normal / wide. | cuts from IS fixed trades |

Tercile cut points (IS fixed-mode trades, applied unchanged to OOS): `time_vol_regime` 0.876 / 1.107; `time_vol_trend` 0.857 / 1.079; `time_range_regime` 0.815 / 1.167; `time_asia_regime` 0.833 / 1.188.

**How lookahead was avoided.**
- Signal-side features use only bars up to and including the signal candle, i.e. what is known at its close.
- Every "usual level" baseline is a 20-session rolling median shifted by one session, so today never enters its own baseline. A self-check in `build_features.py` recomputes 300 baselines naively. I also recomputed range-so-far and the Asia ratio naively for 402 random trades: 0 mismatches.
- The Asia range is only used for signals closing at or after 06:00 London.
- Fill-time columns describe when the resting order filled. Filtering on them means "only let the order work inside the window", which needs no future information.
- Tercile cuts come from IS data only.

## Notes on the engine / spec

- **Ambiguous fills** (see the caveat above) are the largest single effect found. They are not a bug, since the spec states the rule. But they matter for any comparison between candle-type stops, charts or contexts whose ambiguous share differs. In fixed/next mode the only alternative ordering (low first) means the order would have been cancelled by the signal-low invalidation, so "ambiguous dropped" is the exact upper bound there.
- **eod horizon differs by fill time**: a 21:00 fill has ~1 h to run, a 00:00 fill ~22 h. Hit rates for wide stops late in the day are truncated. Expectancy comparisons are unaffected, and the 240-minute view in `timing_slots.csv` (`variant = pess@240min`) confirms it.
- The 1m chart's gross R is measured against a median stop of $0.45 (candle) / $1.2–3.6 (pivot). Those are the dollar sizes behind any gross edge quoted for it.
- Extra universes built for this study: `output/universe_1m_ema10.pkl` (359,481 fills), `universe_5m_ema10.pkl` (64,688), `universe_3m_ema9.pkl` (112,694), via the unmodified `build_universe.py`.

## Files

- Scripts (`agents/timing/`): `build_features.py` (feature table), `evalkit.py` (protocol stats, session bootstrap, ambiguous-fill treatments), `analyze_3m.py` (IS tables), `cross_tf.py` (1m/5m/3m-EMA9 comparison, IS), `oos.py` (OOS for what was taken forward), `report.py` (this file), `run_build_universe.py` (runs `build_universe.py` unchanged and prints peak memory).
- CSVs (`reports/`): `timing_slots.csv` (every 30-min slot × 6 views, plus path heuristic and 240-min horizon), `timing_slots60.csv`, `timing_slot_consistency.csv`, `timing_slot_heterogeneity.csv`, `timing_windows.csv`, `timing_window_diffs.csv`, `timing_mode_diffs.csv`, `timing_dow.csv`, `timing_year.csv`, `timing_vol_regimes.csv`, `timing_vol_regime_diffs.csv`, `timing_vol_trend_robustness.csv`, `timing_vol_deciles.csv`, `timing_exit.csv`, `timing_timestop.csv`, `timing_tf_segments.csv`, `timing_tf_diffs.csv`, `timing_oos.csv`, `timing_oos_diffs.csv`.
- Reproduce: `python build_universe.py --tf 1 --ema 10` (also `--tf 5 --ema 10`, `--tf 3 --ema 9`), then `python agents/timing/build_features.py`, `analyze_3m.py`, `cross_tf.py`, `oos.py`, `report.py`. Total runtime is about 3 min, and peak memory about 1.1 GB (while the 1m universe is loaded).

