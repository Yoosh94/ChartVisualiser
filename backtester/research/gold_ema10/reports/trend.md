# Trend agent — higher-timeframe trend and "15m pullback to the 9 EMA"

Scope: the 3m / 10-EMA universe (`output/universe_3m_ema10.pkl`), fills 06:00–10:00 London unless
stated, gross R (no spread), IS = fills before 2025, OOS = 2025-01-01 → 2026-09-21. Default view is
`fixed` + `candle_b10`; every claim was also checked on `pivot` stops and `trail` mode. CIs are 95%
session-bootstrap (2,000 resamples of `sess_ny` days; groups in one frame share the resampling, so
CIs on differences account for shared days).

## Answer

1. **HTF trend alignment is a weak filter, not an edge.** Of the five trend definitions, only the
   EMA21-slope ones (`slope`, and `strong` = slope & stack agree, which is nearly the same set)
   separate with-trend from counter-trend setups in IS. EMA9/21 `stack`, close vs `ema50` and swing
   `structure` do not (with−against within ±0.05R in the pooled frames; the sign flips across
   frames and years).
2. **Best IS: 30m EMA21 slope.** With-trend: n = 1,324 IS (22/month), exp +0.039R at TP 1R and
   +0.060R at TP 2R, against the baseline's +0.004 / +0.007 (baseline n = 3,910, 65/month). With minus against at TP 2R:
   +0.111R [−0.004, +0.227]; positive in all five IS years. Caveats that make me discount it:
   in IS **all of it came from shorts** (shorts +0.227R, longs −0.009R). Outside 06:00–10:00 it is
   weaker (+0.023R for the rest of the day combined) and it **reverses 13:00–17:00 London** (−0.054R).
   It **fades at 1h and flips sign at 4h** (no dose-response in timeframe). The 0.15-ATR dead zone I set in advance happens to be the IS peak (other dead zones give
   +0.05…+0.08R). 15m slope is smaller (+0.059R) but balanced across long/short.
3. **OOS (n = 453, 22/month): the 30m-slope filter does not survive convincingly.** At TP 2R it
   beats the baseline by +0.018R [−0.091, +0.129] (fixed/candle_b10), +0.051R (fixed/pivot),
   −0.040R (trail/candle_b10) and +0.071R (trail/pivot). None of those CIs excludes 0. Every
   configuration was positive in 2025 (a +65% gold year) and negative in 2026. The IS short-side
   concentration did not replicate (OOS shorts +0.035R, longs +0.049R with−against). Use it at most as
   a tie-breaker: "don't take the setup against a clearly sloping 30m EMA21".
4. **The trader's exact idea — 15m with-trend AND pullback to the 15m 9 EMA — adds nothing IS.**
   n = 952 IS (16/month), exp +0.012 / +0.017R at TP 1R / 2R, i.e. −0.004R vs plain 15m with-trend.
   No lookback (10/20/40 bars) and no pullback depth (none / ema9 / ema21 / beyond21) ranks the same way
   across stops, modes, directions or years. OOS it looked better (n = 301, +0.050 / +0.146R, CI
   includes 0), but only because of 2025 (+0.278R at TP 2R, n = 169); 2026 was −0.023R (n = 132).
   With no IS support, I read the OOS gain as regime luck and do not recommend it.
5. **Max-R shape and timing barely change.** Between 1R and 10R, with-trend setups sit 1–9% above
   the random-walk curve P(max R ≥ x) = 1/(1+x); counter-trend setups sit 0–10% below. The whole curve
   shifts rather than growing a fatter right tail. The one clear tail effect: with pivot stops,
   counter-slope trades reach ≥ 5R less often (30m: −3.2 pp [−5.1, −1.5] vs baseline). Time to max is
   unchanged with candle_b10: median 4 min overall, and for trades that make ≥ 1R the max comes at a
   median of 21–22 min (q75 ≈ 100 min) in every segment. With pivot stops, with-slope trades reach 2R
   about 20 min sooner (median 55 vs 75 min).

6. **Not an ambiguous-fill artefact (§5).** With-trend segments have *more* ambiguous fill bars
   than counter-trend ones on candle_b10 (IS 3.2–3.6% vs 2.0–2.7%; baseline 3.1%). So the engine's
   full-loss rule understates the trend filter slightly. Re-scoring those trades with the timing agent's
   `mid` / `opt` treatments widens the 30m-slope gap at TP 2R from +0.111 to +0.120 / +0.130R and
   leaves every conclusion unchanged, including the null result for the pullback. On the pivot stop
   (ambiguous fills ≈ 0–0.3%), the 30m-slope filter keeps its sign in IS and OOS but is smaller.
   Vs baseline at TP 2R it is +0.037 / +0.016R IS and +0.051 / +0.071R OOS (fixed / trail), and no CI
   excludes 0. By the lead's pivot gate it is a consistent-looking but unproven effect.

Confidence: IS effects are about the size of the noise (±0.05–0.08R on n ≈ 1,300). The OOS
test is mixed on candle_b10 and small-but-consistent on pivot stops, so I would not rank HTF trend as
a primary context. The feature table is there for the synthesis to combine with levels / zones /
timing.

## 1. With-trend vs against vs neutral (IS, fixed / candle_b10, 06–10 London)

Segments with n < 100 are omitted (`stack` / `ema50` are almost never neutral).

| HTF trend | align | n IS | /mo | P≥1R | P≥2R | P≥3R | exp TP1 [95% CI] | exp TP2 [95% CI] | exp TP3 | med maxR | med t_max | with−against TP2 [CI] |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline |  | 3910 | 65.2 | 0.502 | 0.336 | 0.255 | +0.004 [-0.026, +0.037] | +0.007 [-0.037, +0.055] | +0.021 | 1.01 | 4 |  |
| 15m stack | with | 1989 | 33.1 | 0.506 | 0.340 | 0.264 | +0.012 [-0.032, +0.059] | +0.021 [-0.043, +0.089] | +0.055 | 1.03 | 4 | +0.028 [-0.064, +0.123] |
| 15m stack | against | 1921 | 32.0 | 0.498 | 0.331 | 0.246 | -0.004 [-0.047, +0.041] | -0.007 [-0.071, +0.057] | -0.014 | 0.99 | 4 |  |
| 15m slope | with | 1319 | 22.0 | 0.517 | 0.340 | 0.264 | +0.034 [-0.019, +0.092] | +0.018 [-0.059, +0.100] | +0.055 | 1.07 | 4 | +0.059 [-0.047, +0.177] |
| 15m slope | against | 1323 | 22.1 | 0.491 | 0.320 | 0.237 | -0.017 [-0.073, +0.038] | -0.041 [-0.112, +0.033] | -0.052 | 0.97 | 4 |  |
| 15m slope | neutral | 1268 | 21.1 | 0.498 | 0.349 | 0.266 | -0.003 [-0.055, +0.049] | +0.045 [-0.030, +0.127] | +0.063 | 0.99 | 4 |  |
| 15m strong | with | 1299 | 21.6 | 0.518 | 0.340 | 0.265 | +0.036 [-0.017, +0.094] | +0.020 [-0.057, +0.100] | +0.059 | 1.08 | 4 | +0.055 [-0.055, +0.175] |
| 15m strong | against | 1302 | 21.7 | 0.494 | 0.322 | 0.238 | -0.012 [-0.069, +0.044] | -0.035 [-0.106, +0.042] | -0.046 | 0.98 | 4 |  |
| 15m ema50 | with | 2077 | 34.6 | 0.508 | 0.334 | 0.258 | +0.016 [-0.026, +0.060] | +0.001 [-0.062, +0.064] | +0.032 | 1.03 | 4 | -0.014 [-0.103, +0.076] |
| 15m ema50 | against | 1829 | 30.5 | 0.496 | 0.338 | 0.253 | -0.008 [-0.052, +0.041] | +0.015 [-0.048, +0.081] | +0.011 | 0.98 | 4 |  |
| 15m structure | with | 1191 | 19.9 | 0.491 | 0.324 | 0.243 | -0.018 [-0.075, +0.039] | -0.028 [-0.108, +0.058] | -0.026 | 0.98 | 4 | -0.006 [-0.126, +0.115] |
| 15m structure | against | 1156 | 19.3 | 0.508 | 0.326 | 0.246 | +0.015 [-0.040, +0.073] | -0.022 [-0.108, +0.063] | -0.018 | 1.03 | 5 |  |
| 15m structure | neutral | 1563 | 26.1 | 0.507 | 0.352 | 0.271 | +0.013 [-0.035, +0.062] | +0.055 [-0.013, +0.128] | +0.086 | 1.03 | 4 |  |
| 30m stack | with | 1986 | 33.1 | 0.509 | 0.343 | 0.264 | +0.017 [-0.029, +0.063] | +0.030 [-0.035, +0.094] | +0.057 | 1.04 | 4 | +0.046 [-0.043, +0.137] |
| 30m stack | against | 1920 | 32.0 | 0.496 | 0.328 | 0.246 | -0.008 [-0.052, +0.039] | -0.016 [-0.079, +0.049] | -0.014 | 0.98 | 5 |  |
| 30m slope | with | 1324 | 22.1 | 0.520 | 0.353 | 0.273 | +0.039 [-0.016, +0.096] | +0.060 [-0.021, +0.143] | +0.090 | 1.10 | 4 | +0.111 [-0.004, +0.227] |
| 30m slope | against | 1274 | 21.2 | 0.486 | 0.316 | 0.233 | -0.028 [-0.083, +0.028] | -0.051 [-0.129, +0.030] | -0.066 | 0.95 | 5 |  |
| 30m slope | neutral | 1312 | 21.9 | 0.501 | 0.337 | 0.259 | +0.001 [-0.052, +0.056] | +0.010 [-0.061, +0.089] | +0.036 | 1.00 | 4 |  |
| 30m strong | with | 1309 | 21.8 | 0.521 | 0.354 | 0.273 | +0.042 [-0.013, +0.097] | +0.063 [-0.019, +0.146] | +0.091 | 1.11 | 4 | +0.113 [-0.002, +0.231] |
| 30m strong | against | 1238 | 20.6 | 0.486 | 0.317 | 0.233 | -0.028 [-0.084, +0.032] | -0.050 [-0.133, +0.030] | -0.068 | 0.95 | 5 |  |
| 30m ema50 | with | 1999 | 33.3 | 0.508 | 0.344 | 0.265 | +0.015 [-0.028, +0.060] | +0.031 [-0.031, +0.099] | +0.060 | 1.03 | 4 | +0.048 [-0.040, +0.133] |
| 30m ema50 | against | 1907 | 31.8 | 0.497 | 0.328 | 0.245 | -0.007 [-0.052, +0.039] | -0.017 [-0.079, +0.045] | -0.018 | 0.98 | 4 |  |
| 30m structure | with | 1183 | 19.7 | 0.523 | 0.358 | 0.269 | +0.046 [-0.013, +0.105] | +0.072 [-0.010, +0.154] | +0.075 | 1.12 | 4 | +0.037 [-0.081, +0.145] |
| 30m structure | against | 1191 | 19.9 | 0.517 | 0.345 | 0.262 | +0.034 [-0.022, +0.092] | +0.035 [-0.044, +0.116] | +0.049 | 1.08 | 5 |  |
| 30m structure | neutral | 1536 | 25.6 | 0.475 | 0.312 | 0.240 | -0.051 [-0.101, -0.000] | -0.065 [-0.136, +0.007] | -0.042 | 0.92 | 4 |  |

(P≥0.5/1.5/4/5R, TP 1.5R and every other frame: `reports/trend_q1_alignment.csv`.)

**Robustness: with minus against, exp at TP 2R (IS).** L / S = longs / shorts only; "rest-of-day" =
fills outside 06–10 (n ≈ 18k fixed, 33k trail).

| HTF trend | fixed b10 | fixed b10 L | fixed b10 S | fixed pivot | trail b10 | trail pivot | rest-of-day fixed b10 | rest-of-day trail b10 | years >0 | by year 2020…2024 |
|---|---|---|---|---|---|---|---|---|---|---|
| 15m stack | +0.028 | +0.037 | +0.016 | +0.030 | +0.062 | +0.038 | +0.012 | -0.010 | 4/5 | +0.02 -0.02 +0.01 +0.03 +0.10 |
| 15m slope | +0.059 | +0.067 | +0.048 | +0.050 | +0.076 | +0.059 | +0.023 | +0.001 | 4/5 | +0.08 -0.03 +0.12 +0.02 +0.10 |
| 15m strong | +0.055 | +0.063 | +0.043 | +0.052 | +0.077 | +0.060 | +0.027 | +0.003 | 4/5 | +0.08 -0.05 +0.11 +0.01 +0.12 |
| 15m ema50 | -0.014 | -0.017 | -0.017 | -0.029 | +0.037 | +0.024 | +0.025 | -0.005 | 2/5 | -0.03 -0.11 +0.02 -0.04 +0.08 |
| 15m structure | -0.006 | -0.030 | +0.016 | -0.047 | -0.031 | -0.005 | -0.032 | -0.040 | 2/5 | -0.12 -0.12 +0.00 +0.23 -0.00 |
| 30m stack | +0.046 | +0.001 | +0.083 | +0.033 | +0.033 | +0.017 | -0.004 | -0.017 | 4/5 | -0.01 +0.10 +0.06 +0.02 +0.06 |
| 30m slope | +0.111 | -0.009 | +0.227 | +0.066 | +0.079 | +0.036 | +0.023 | -0.005 | 5/5 | +0.14 +0.18 +0.08 +0.05 +0.11 |
| 30m strong | +0.113 | -0.001 | +0.222 | +0.069 | +0.081 | +0.040 | +0.019 | -0.007 | 5/5 | +0.14 +0.18 +0.07 +0.04 +0.12 |
| 30m ema50 | +0.048 | +0.005 | +0.083 | -0.001 | +0.036 | +0.008 | +0.008 | +0.003 | 4/5 | +0.16 +0.07 +0.03 -0.07 +0.05 |
| 30m structure | +0.037 | +0.100 | -0.030 | +0.025 | +0.007 | +0.042 | +0.026 | +0.013 | 3/5 | -0.01 -0.01 +0.07 +0.14 +0.01 |

Extra IS checks behind the caveats (all `reports/trend_supp_*.csv`):

- **HTF ladder** (with−against TP 2R; the same definitions on 1h / 4h, IS only, not in the feature
  table). The effect does not grow with timeframe; it fades by 1h and turns negative at 4h in fixed
  mode:

  | HTF | def | fixed b10 | fixed pivot | trail b10 | trail pivot |
  |---|---|---|---|---|---|
  | 15m | slope | +0.059 | +0.050 | +0.076 | +0.059 |
  | 30m | slope | +0.111 | +0.066 | +0.079 | +0.036 |
  | 1h | slope | +0.040 | +0.051 | +0.011 | +0.050 |
  | 4h | slope | -0.060 | -0.026 | -0.006 | +0.015 |
  | 15m | stack | +0.028 | +0.030 | +0.062 | +0.038 |
  | 30m | stack | +0.046 | +0.033 | +0.033 | +0.017 |
  | 1h | stack | -0.034 | -0.004 | -0.031 | -0.004 |
  | 4h | stack | -0.053 | -0.051 | -0.008 | +0.003 |

- **Slope dead zone** (with−against TP 2R, n with-trend in brackets). 0.15 was fixed before looking
  at results. For 30m fixed it is the IS peak. For 15m in trail mode the gap grows with slope
  strength, +0.06 → +0.16 (the only dose-response I found):

  | mode | HTF | dz 0 | dz 0.05 | dz 0.1 | dz 0.15 | dz 0.25 | dz 0.4 |
  |---|---|---|---|---|---|---|---|
  | fixed | 15m | +0.058 (1951) | +0.049 (1740) | +0.040 (1521) | +0.059 (1319) | +0.071 (965) | +0.119 (543) |
  | fixed | 30m | +0.047 (1958) | +0.051 (1750) | +0.053 (1504) | +0.111 (1324) | +0.078 (926) | +0.060 (487) |
  | trail | 15m | +0.061 (3555) | +0.068 (3190) | +0.083 (2808) | +0.076 (2455) | +0.102 (1771) | +0.161 (968) |
  | trail | 30m | +0.050 (3517) | +0.056 (3115) | +0.050 (2705) | +0.079 (2364) | +0.065 (1655) | +0.047 (866) |

- **Time of day** (slope, with−against TP 2R, fixed / candle_b10, n in brackets). Mildly positive
  00:00–13:00, negative 13:00–17:00 (the NY open). The 30m short-side effect shows up in most windows:

  | HTF | dir | 00-06 | 06-10 | 10-13 | 13-17 | 17-24 |
  |---|---|---|---|---|---|---|
  | 15m slope | both | +0.099 (5841) | +0.059 (3910) | +0.000 (3037) | -0.051 (3837) | +0.013 (5666) |
  | 30m slope | both | +0.050 (5841) | +0.111 (3910) | +0.048 (3037) | -0.054 (3837) | +0.036 (5666) |
  | 30m slope | long | -0.007 (2935) | -0.009 (1926) | -0.003 (1533) | -0.035 (1958) | -0.025 (2909) |
  | 30m slope | short | +0.092 (2906) | +0.227 (1984) | +0.081 (1504) | -0.082 (1879) | +0.105 (2757) |

- **Direction × year:** 30m-slope shorts had a positive with−against gap in 15 of 15 IS year×frame
  cells (fixed b10, trail b10, fixed pivot), including the flat gold years 2021–22; longs were
  positive in 8 of 15. It did not carry into OOS (§4).
- **Strength quintiles** (direction-adjusted slope): the strongest counter-slope quintile is the worst
  in 5 of 6 frames (−0.02…−0.05R at TP 1R), but the middle quintiles are not ordered. It is roughly
  monotonic only in trail mode.
- **Confounders:** stop size in ATR (0.93–0.95), signal-candle range and leg length are the same for
  with and against. Ambiguous fills are slightly *higher* with-trend (3.6% vs 2.2% IS), so the
  conservative intrabar rule costs with-trend ≈ 0.01R more than against.

## 2. The trader's idea: with-trend AND pullback to the HTF 9 EMA (IS, fixed / candle_b10)

"+ pb9" = the 3m pullback that armed the setup reached the HTF EMA9 (within 0.1 HTF-ATR) and no HTF
bar closed beyond the EMA21 inside the window. Depth buckets partition the with-trend trades. Last
column = segment minus plain with-trend at TP 2R.

| HTF trend | segment | n IS | P≥1R | P≥3R | exp TP1 [CI] | exp TP2 [CI] | exp TP3 | minus plain with-trend, TP2 |
|---|---|---|---|---|---|---|---|---|
| baseline |  | 3910 | 0.502 | 0.255 | +0.004 [-0.026, +0.037] | +0.007 [-0.037, +0.055] | +0.021 |  |
| 15m stack | with | 1989 | 0.506 | 0.264 | +0.012 [-0.032, +0.059] | +0.021 [-0.043, +0.089] | +0.055 |  |
| 15m stack | + pb9_L10 | 979 | 0.508 | 0.253 | +0.015 [-0.045, +0.082] | -0.014 [-0.099, +0.079] | +0.013 | -0.035 |
| 15m stack | + pb9_L20 | 952 | 0.506 | 0.267 | +0.012 [-0.048, +0.080] | +0.017 [-0.074, +0.112] | +0.067 | -0.004 |
| 15m stack | + pb9_L40 | 775 | 0.510 | 0.267 | +0.019 [-0.055, +0.091] | +0.045 [-0.059, +0.155] | +0.068 | +0.024 |
| 15m stack | + pb9fresh_L20 | 620 | 0.508 | 0.268 | +0.016 [-0.060, +0.097] | +0.025 [-0.076, +0.147] | +0.070 | +0.004 |
| 15m stack | + ~pb9_L20 | 1037 | 0.506 | 0.261 | +0.012 [-0.046, +0.080] | +0.024 [-0.061, +0.118] | +0.045 | +0.003 |
| 15m stack | + depth=none | 271 | 0.509 | 0.258 | +0.018 [-0.099, +0.140] | +0.074 [-0.091, +0.252] | +0.033 | +0.053 |
| 15m stack | + depth=ema9 | 451 | 0.525 | 0.279 | +0.051 [-0.043, +0.143] | +0.050 [-0.075, +0.186] | +0.117 | +0.029 |
| 15m stack | + depth=ema21 | 522 | 0.490 | 0.255 | -0.019 [-0.104, +0.066] | -0.023 [-0.138, +0.096] | +0.019 | -0.044 |
| 15m stack | + depth=beyond21 | 745 | 0.505 | 0.263 | +0.009 [-0.061, +0.085] | +0.015 [-0.080, +0.125] | +0.052 | -0.006 |
| 30m slope | with | 1324 | 0.520 | 0.273 | +0.039 [-0.016, +0.096] | +0.060 [-0.021, +0.143] | +0.090 |  |
| 30m slope | + pb9_L10 | 620 | 0.508 | 0.261 | +0.016 [-0.061, +0.097] | +0.040 [-0.069, +0.151] | +0.045 | -0.020 |
| 30m slope | + pb9_L20 | 741 | 0.516 | 0.271 | +0.031 [-0.036, +0.103] | +0.048 [-0.051, +0.153] | +0.085 | -0.012 |
| 30m slope | + pb9_L40 | 809 | 0.511 | 0.266 | +0.021 [-0.050, +0.092] | +0.041 [-0.057, +0.150] | +0.062 | -0.019 |
| 30m slope | + pb9fresh_L20 | 511 | 0.509 | 0.264 | +0.018 [-0.066, +0.103] | +0.004 [-0.110, +0.132] | +0.057 | -0.056 |
| 30m slope | + ~pb9_L20 | 583 | 0.525 | 0.274 | +0.050 [-0.028, +0.127] | +0.075 [-0.041, +0.193] | +0.097 | +0.015 |
| 30m slope | + depth=none | 529 | 0.522 | 0.268 | +0.043 [-0.043, +0.125] | +0.048 [-0.072, +0.171] | +0.073 | -0.012 |
| 30m slope | + depth=ema9 | 450 | 0.509 | 0.273 | +0.018 [-0.071, +0.109] | +0.040 [-0.092, +0.176] | +0.093 | -0.020 |
| 30m slope | + depth=ema21 | 306 | 0.526 | 0.278 | +0.052 [-0.062, +0.171] | +0.088 [-0.068, +0.251] | +0.111 | +0.028 |
| 30m slope | + depth=beyond21 | 39 | 0.564 | 0.282 | +0.128 [-0.200, +0.442] | +0.231 [-0.195, +0.688] | +0.128 | (n<100) |

**Does any pullback variant hold up?** Segment minus plain with-trend at TP 2R across frames, with n
in brackets:

| HTF trend | segment | fixed b10 | fixed b10 L | fixed b10 S | fixed pivot | trail b10 | trail pivot | by year 2020…2024 (fixed b10) |
|---|---|---|---|---|---|---|---|---|
| 15m stack | + pb9_L20 | -0.004 (952) | +0.011 (502) | -0.020 (450) | +0.012 (952) | -0.023 (1730) | -0.022 (1730) | +0.11 -0.07 -0.06 +0.13 -0.12 |
| 15m stack | + depth=ema9 | +0.029 (451) | +0.048 (245) | +0.005 (206) | -0.003 (451) | -0.042 (806) | +0.013 (806) | +0.10 -0.05 -0.06 +0.27 -0.10 |
| 15m stack | + depth=ema21 | -0.044 (522) | -0.060 (266) | -0.027 (256) | +0.011 (522) | -0.007 (954) | -0.061 (954) | +0.13 -0.12 -0.06 -0.00 -0.17 |
| 15m stack | + depth=beyond21 | -0.006 (745) | -0.001 (358) | -0.008 (387) | +0.028 (745) | +0.002 (1356) | +0.049 (1356) | -0.14 +0.01 +0.06 -0.09 +0.18 |
| 30m slope | + pb9_L20 | -0.012 (741) | -0.048 (416) | +0.037 (325) | +0.039 (741) | -0.013 (1330) | -0.019 (1330) | +0.04 +0.05 -0.04 -0.07 -0.03 |
| 30m slope | + depth=ema9 | -0.020 (450) | -0.062 (255) | +0.037 (195) | -0.006 (450) | -0.017 (822) | -0.065 (822) | +0.05 -0.01 +0.08 -0.09 -0.12 |
| 30m slope | + depth=ema21 | +0.028 (306) | +0.009 (170) | +0.052 (136) | +0.120 (306) | +0.022 (547) | +0.075 (547) | +0.02 +0.14 -0.20 -0.02 +0.22 |

None. The best-looking bucket in one frame is noise in the next (e.g. 15m depth = ema9 by year:
+0.10, −0.05, −0.06, +0.27, −0.10). A continuous check agrees
(`trend_supp_pb_distance.csv`). Bins of how close the pullback came to the EMA9 (from > 0.5 ATR
short of it to > 1 ATR through it) are not monotonic in any frame. "Just touched it" (−0.2…+0.1
ATR) is among the better bins, but so is "never came near it" (> 0.5 ATR). All other definitions,
lookbacks and the `fresh` variant are in `reports/trend_q2_pullback.csv` / `trend_q2_by_year.csv`.

## 3. Max-R distribution shape and time to max (IS, 06–10)

`lift≥x` = P(max R ≥ x) × (1 + x), so 1.00 = the random-walk curve 1/(1+x). max R is capped at 20.

**fixed / candle_b10**

| segment | n IS | lift≥0.5 | lift≥1 | lift≥2 | lift≥3 | lift≥5 | lift≥10 | lift≥20 | P(≥3 given ≥1) | mean maxR | ΔP(≥5R) vs base [CI] |
|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | 3910 | 1.00 | 1.00 | 1.01 | 1.02 | 1.01 | 1.02 | 0.83 | 0.51 | 3.03 |  |
| 15m stack with | 1989 | 0.98 | 1.01 | 1.02 | 1.06 | 1.05 | 1.04 | 0.91 | 0.52 | 3.09 | +0.007 [-0.005, +0.020] |
| 15m stack against | 1921 | 1.01 | 1.00 | 0.99 | 0.98 | 0.96 | 1.00 | 0.74 | 0.49 | 2.96 | -0.007 [-0.020, +0.005] |
| 30m slope with | 1324 | 0.98 | 1.04 | 1.06 | 1.09 | 1.06 | 1.07 | 0.92 | 0.52 | 3.18 | +0.010 [-0.007, +0.027] |
| 30m slope against | 1274 | 1.00 | 0.97 | 0.95 | 0.93 | 0.93 | 0.90 | 0.69 | 0.48 | 2.83 | -0.013 [-0.031, +0.004] |
| 15m stack with & pb9 | 952 | 0.98 | 1.01 | 1.02 | 1.07 | 1.01 | 0.97 | 0.88 | 0.53 | 3.02 | +0.001 [-0.019, +0.024] |

**fixed / pivot** (wider stop, so the far tail is thinner for everyone)

| segment | n IS | lift≥0.5 | lift≥1 | lift≥2 | lift≥3 | lift≥5 | lift≥10 | lift≥20 | P(≥3 given ≥1) | mean maxR | ΔP(≥5R) vs base [CI] |
|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | 3910 | 1.01 | 1.02 | 1.02 | 0.99 | 0.91 | 0.65 | 0.23 | 0.49 | 2.56 |  |
| 15m stack with | 1989 | 1.01 | 1.02 | 1.03 | 1.02 | 0.99 | 0.71 | 0.23 | 0.50 | 2.66 | +0.013 [+0.001, +0.026] |
| 15m stack against | 1921 | 1.01 | 1.01 | 1.00 | 0.97 | 0.83 | 0.58 | 0.23 | 0.48 | 2.46 | -0.013 [-0.027, -0.001] |
| 30m slope with | 1324 | 1.00 | 1.02 | 1.06 | 1.02 | 0.99 | 0.73 | 0.27 | 0.50 | 2.69 | +0.012 [-0.005, +0.031] |
| 30m slope against | 1274 | 1.00 | 0.99 | 0.98 | 0.93 | 0.72 | 0.50 | 0.20 | 0.47 | 2.31 | -0.032 [-0.051, -0.015] |
| 15m stack with & pb9 | 952 | 1.00 | 1.01 | 1.05 | 1.02 | 0.98 | 0.70 | 0.22 | 0.50 | 2.63 | +0.010 [-0.012, +0.032] |

Time (minutes from fill). t_max = when the pre-stop maximum was set; "if ≥1R" = trades whose max
R reached 1.

| frame | segment | n | med t_max (all) | t_max q25 if ≥1R | q50 | q75 | q90 | med t to 1R | to 2R | to 3R |
|---|---|---|---|---|---|---|---|---|---|---|
| fixed/candle_b10 | baseline | 3910 | 4 | 7 | 22 | 100 | 359 | 4 | 10 | 19 |
| fixed/candle_b10 | 30m slope with | 1324 | 4 | 7 | 21 | 98 | 340 | 4 | 10 | 18 |
| fixed/candle_b10 | 30m slope against | 1274 | 5 | 8 | 22 | 107 | 361 | 4 | 10 | 18 |
| fixed/candle_b10 | 15m stack with & pb9 | 952 | 4 | 6 | 19 | 86 | 358 | 3 | 9 | 17 |
| fixed/pivot | baseline | 3910 | 28 | 46 | 153 | 368 | 553 | 25 | 63 | 118 |
| fixed/pivot | 30m slope with | 1324 | 26 | 40 | 141 | 350 | 543 | 22 | 55 | 102 |
| fixed/pivot | 30m slope against | 1274 | 30 | 50 | 164 | 374 | 567 | 29 | 75 | 121 |
| fixed/pivot | 15m stack with & pb9 | 952 | 24 | 37 | 141 | 356 | 547 | 22 | 53 | 124 |

Trail mode and the 15m-slope / 30m-stack rows look the same (`reports/trend_q3_shape.csv`).

## 4. OOS — only the configurations fixed on IS

Frozen before OOS was opened. R1 = 30m slope with-trend (best IS). R2 = 15m slope with-trend (the
only one balanced across directions IS). R3 = shorts only, 30m slope down (the IS short-side pattern).
T = the trader's own idea (15m stack with-trend + pb9, L = 20), tested as a stated hypothesis, not as a
recommendation. "sel" = selected trades; exp at TP 1R / TP 2R; R3's baseline is all shorts.

| config | frame | IS n | IS base exp TP1/TP2 | IS sel exp TP1/TP2 | IS sel−base TP2 [CI] | IS with−against TP2 | OOS n | OOS base TP1/TP2 | OOS sel TP1/TP2 | OOS sel−base TP2 [CI] | OOS with−against TP2 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| R1 30m slope with-trend | fixed candle_b10 | 1324 (22.1/mo) | +0.004 / +0.007 | +0.039 / +0.060 | +0.053 [-0.014, +0.118] | +0.111 | 453 (22.0/mo) | -0.008 / +0.048 | +0.020 / +0.066 | +0.018 [-0.091, +0.129] | +0.041 |
|  | fixed pivot | 1324 (22.1/mo) | +0.017 / +0.031 | +0.020 / +0.067 | +0.037 [-0.036, +0.107] | +0.066 | 453 (22.0/mo) | +0.001 / -0.015 | +0.044 / +0.035 | +0.051 [-0.073, +0.162] | +0.125 |
|  | trail candle_b10 | 2364 (39.4/mo) | +0.010 / +0.027 | +0.040 / +0.064 | +0.038 [-0.011, +0.082] | +0.079 | 855 (41.4/mo) | -0.010 / +0.044 | -0.039 / +0.003 | -0.040 [-0.113, +0.034] | -0.034 |
|  | trail pivot | 2364 (39.4/mo) | +0.027 / +0.037 | +0.033 / +0.053 | +0.016 [-0.041, +0.072] | +0.036 | 855 (41.4/mo) | +0.021 / +0.005 | +0.086 / +0.076 | +0.071 [-0.024, +0.167] | +0.178 |
| R2 15m slope with-trend | fixed candle_b10 | 1319 (22.0/mo) | +0.004 / +0.007 | +0.034 / +0.018 | +0.011 [-0.051, +0.080] | +0.059 | 460 (22.3/mo) | -0.008 / +0.048 | -0.026 / -0.009 | -0.057 [-0.166, +0.048] | -0.023 |
|  | fixed pivot | 1319 (22.0/mo) | +0.017 / +0.031 | +0.026 / +0.043 | +0.013 [-0.060, +0.082] | +0.050 | 460 (22.3/mo) | +0.001 / -0.015 | +0.022 / -0.015 | +0.000 [-0.116, +0.118] | +0.065 |
|  | trail candle_b10 | 2455 (40.9/mo) | +0.010 / +0.027 | +0.032 / +0.057 | +0.030 [-0.019, +0.075] | +0.076 | 849 (41.1/mo) | -0.010 / +0.044 | -0.051 / -0.035 | -0.079 [-0.154, -0.005] | -0.081 |
|  | trail pivot | 2455 (40.9/mo) | +0.027 / +0.037 | +0.039 / +0.054 | +0.017 [-0.036, +0.071] | +0.059 | 849 (41.1/mo) | +0.021 / +0.005 | +0.050 / +0.052 | +0.047 [-0.047, +0.142] | +0.107 |
| R3 shorts, 30m slope down | fixed candle_b10 | 588 (9.8/mo) | +0.002 / -0.008 | +0.061 / +0.117 | +0.126 [+0.024, +0.229] | +0.227 | 215 (10.4/mo) | -0.037 / +0.014 | +0.005 / +0.074 | +0.061 [-0.104, +0.226] | +0.035 |
|  | fixed pivot | 588 (9.8/mo) | +0.004 / +0.009 | +0.024 / +0.087 | +0.078 [-0.031, +0.183] | +0.106 | 215 (10.4/mo) | +0.024 / +0.051 | +0.033 / +0.033 | -0.019 [-0.184, +0.147] | +0.050 |
|  | trail candle_b10 | 1031 (17.2/mo) | +0.000 / +0.002 | +0.047 / +0.085 | +0.083 [+0.010, +0.163] | +0.172 | 385 (18.7/mo) | -0.044 / +0.012 | -0.065 / +0.013 | +0.001 [-0.114, +0.116] | -0.020 |
|  | trail pivot | 1031 (17.2/mo) | +0.006 / +0.009 | +0.030 / +0.085 | +0.076 [-0.008, +0.166] | +0.102 | 385 (18.7/mo) | +0.041 / +0.031 | +0.100 / +0.114 | +0.082 [-0.059, +0.221] | +0.212 |
| T 15m stack with & pb9 (trader idea) | fixed candle_b10 | 952 (15.9/mo) | +0.004 / +0.007 | +0.012 / +0.017 | +0.010 [-0.068, +0.087] | +0.024 | 301 (14.6/mo) | -0.008 / +0.048 | +0.050 / +0.146 | +0.098 [-0.047, +0.246] | +0.097 |
|  | fixed pivot | 952 (15.9/mo) | +0.017 / +0.031 | +0.015 / +0.057 | +0.027 [-0.065, +0.115] | +0.042 | 301 (14.6/mo) | +0.001 / -0.015 | +0.056 / +0.047 | +0.062 [-0.088, +0.212] | +0.096 |
|  | trail candle_b10 | 1730 (28.8/mo) | +0.010 / +0.027 | +0.021 / +0.035 | +0.008 [-0.052, +0.067] | +0.040 | 565 (27.4/mo) | -0.010 / +0.044 | -0.012 / +0.035 | -0.009 [-0.120, +0.098] | -0.041 |
|  | trail pivot | 1730 (28.8/mo) | +0.027 / +0.037 | +0.029 / +0.034 | -0.003 [-0.070, +0.062] | +0.016 | 565 (27.4/mo) | +0.021 / +0.005 | +0.111 / +0.122 | +0.116 [-0.009, +0.236] | +0.169 |

OOS by calendar year (fixed / candle_b10):

| config | year | n base | base exp TP1 | base exp TP2 | n sel | sel exp TP1 | sel exp TP2 |
|---|---|---|---|---|---|---|---|
| R1 30m slope with-trend | 2025 | 781 | +0.017 | +0.072 | 270 | +0.067 | +0.122 |
| R1 30m slope with-trend | 2026 | 538 | -0.045 | +0.015 | 183 | -0.049 | -0.016 |
| R2 15m slope with-trend | 2025 | 781 | +0.017 | +0.072 | 272 | +0.074 | +0.092 |
| R2 15m slope with-trend | 2026 | 538 | -0.045 | +0.015 | 188 | -0.170 | -0.154 |
| R3 shorts, 30m slope down | 2025 | 381 | +0.003 | +0.079 | 114 | +0.105 | +0.263 |
| R3 shorts, 30m slope down | 2026 | 273 | -0.092 | -0.077 | 101 | -0.109 | -0.139 |
| T 15m stack with & pb9 (trader idea) | 2025 | 781 | +0.017 | +0.072 | 169 | +0.172 | +0.278 |
| T 15m stack with & pb9 (trader idea) | 2026 | 538 | -0.045 | +0.015 | 132 | -0.106 | -0.023 |

Verdict: R2 fails OOS with candle_b10 stops. R3's IS edge disappears. R1 keeps a small positive
sign in 3 of 4 frames and is significant in none. T was flat IS and positive OOS only through 2025.
Every configuration helped in trending 2025 and hurt in 2026. That fits "trend filters help when gold
trends and cost you when it doesn't", which is not something a trader can know in advance from these
features. Stops are small in dollars (median candle_b10 risk $0.85 IS, $2.45 OOS), so the gross gains
above would be eaten quickly once spread is included.

## 5. Ambiguous-fill check (candle stops) and the pivot-stop gate

Under the engine's conservative rule, a 1m fill bar that also touches the stop is a full −1R with
max R 0 (`amb_fill`). Its share varies by context, so a candle-stop difference between segments could
be an artefact. Three checks follow (`reports/trend_amb_rates.csv`, `trend_amb_variants.csv`,
`analyze.py amb`).

**(a) Ambiguous-fill share per segment, 06–10 London.** OOS rows only for the pre-registered configs.

| segment | fixed b10 | trail b10 | fixed pivot | trail pivot | fixed candle |
|---|---|---|---|---|---|
| IS baseline | 3.1% | 5.0% | 0.05% | 0.11% | 6.8% |
| IS 15m stack with / against | 3.6% / 2.7% | 4.9% / 5.1% | 0.10% / 0.00% | 0.11% / 0.12% | 7.8% / 5.8% |
| IS 15m slope with / against | 3.2% / 2.0% | 4.8% / 4.6% | 0.08% / 0.00% | 0.04% / 0.13% | 6.9% / 5.1% |
| IS 30m slope with / against | 3.6% / 2.2% | 5.1% / 4.7% | 0.15% / 0.00% | 0.13% / 0.13% | 7.7% / 5.5% |
| IS 15m stack with & pb9 (trader idea) | 2.8% | 4.7% | 0.00% | 0.00% | 7.1% |
| OOS baseline | 2.7% | 5.0% | 0.15% | 0.21% | 6.4% |
| OOS R1 30m slope with / against | 3.3% / 2.6% | 5.7% / 4.2% | 0.22% / 0.00% | 0.23% / 0.12% | 8.6% / 5.8% |
| OOS T trader idea / 15m stack against | 3.0% / 2.4% | 6.4% / 4.2% | 0.00% / 0.15% | 0.18% / 0.17% | 7.6% / 5.8% |

With-trend setups get *more* ambiguous fills than counter-trend ones, so the engine rule biases
against the trend filter, not for it.

**(b) Key differences re-scored** with `agents/timing/evalkit.amb_variant` (imported read-only).
`pess` is the engine rule. `mid` is an O-H-L-C path guess: up-close fill bars are dropped (the order
would not have filled), and other bars keep their excursion to the bar's high. `opt` drops every
ambiguous fill, an upper bound. Values are differences in exp at TP 2R, IS, with 95% CIs where they
matter.

| comparison | fixed b10 pess | mid | opt | trail b10 pess | mid | opt |
|---|---|---|---|---|---|---|
| 30m slope: with − against | +0.111 [−0.004, +0.227] | +0.120 [−0.000, +0.243] | +0.130 [+0.017, +0.243] | +0.079 | +0.077 | +0.087 |
| 30m slope: with − baseline | +0.053 [−0.014, +0.118] | +0.056 [−0.012, +0.127] | +0.060 [−0.008, +0.125] | +0.038 | +0.037 | +0.041 |
| 15m slope: with − against | +0.059 | +0.070 | +0.074 | +0.076 | +0.077 | +0.081 |
| 15m stack: with − against | +0.028 | +0.031 | +0.038 | +0.062 | +0.057 | +0.064 |
| 15m stack: with&pb9 − with (trader idea) | −0.004 | −0.011 | −0.012 | −0.023 | −0.023 | −0.026 |
| 30m slope: with&pb9 − with | −0.012 | −0.009 | −0.006 | −0.013 | −0.006 | −0.003 |
| OOS R1: selected − baseline | +0.018 | +0.022 | +0.025 | −0.040 | −0.039 | −0.035 |
| OOS T: selected − baseline | +0.098 | +0.101 | +0.104 | −0.009 | −0.000 | +0.007 |

No conclusion changes. The trend gaps grow by 0.01–0.02R once ambiguous fills are re-scored, and
the pullback null stays null. The trail/candle_b10 OOS failure of R1 is not an ambiguity effect.
Every row at every TP is in `trend_amb_variants.csv`.

**(c) Pivot-stop gate** (ambiguous fills ≈ 0–0.3%, so this is the artefact-free view). Values are
exp differences at TP 2R, with TP 1R in brackets where it matters:

| comparison | IS fixed pivot | IS trail pivot | OOS fixed pivot | OOS trail pivot |
|---|---|---|---|---|
| 30m slope: with − baseline | +0.037 [−0.036, +0.107] | +0.016 [−0.041, +0.072] | +0.051 [−0.073, +0.162] | +0.071 [−0.024, +0.167] (TP1 +0.065 [+0.003, +0.130]) |
| 30m slope: with − against | +0.066 [−0.065, +0.193] | +0.036 [−0.072, +0.140] | +0.125 [−0.097, +0.328] | +0.178 [+0.002, +0.361] |
| 15m slope: with − against | +0.050 [−0.075, +0.179] | +0.059 [−0.039, +0.156] | +0.065 | +0.107 |
| 15m stack: with − against | +0.030 | +0.038 | | |
| trader idea (T): selected − baseline | +0.027 [−0.065, +0.115] | −0.003 [−0.070, +0.062] | +0.062 [−0.088, +0.212] | +0.116 [−0.009, +0.236] |

On pivot stops the 30m-slope filter keeps the same sign in IS and OOS, at about ⅓–⅔ of its
candle_b10 size in IS. Counter-slope trades are the weakest group in both samples. Only two OOS
cells clear zero, both in trail mode and both at the edge. The trader's idea still has no IS support
on pivot stops (+0.027 / −0.003R). Verdict: the HTF-slope effect passes the pivot gate on sign but
not on significance. Treat it as a small, plausible tilt ("avoid trading against the 30m EMA21
slope"), not a demonstrated edge.

## 6. Feature table — `features/trend.pkl`

109,297 rows (every trade of `output/universe_3m_ema10.pkl`, all modes, both directions), indexed by
`trade_id`, 62 columns. `<tf>` ∈ {15, 30}. HTF bars = `engine.make_bars(m1, tf)`. EMAs = `engine.ema`
(TradingView `ta.ema`) on HTF closes. ATR = `engine.atr(·, 14)`. **J** = the last HTF bar complete at
the signal close.

| column | type | definition |
|---|---|---|
| `trend_<tf>_htf_ts` | int64 | open time (epoch s, UTC) of HTF bar J; every trend column below is read from J |
| `trend_<tf>_stack` | int8 | +1 if EMA9 > EMA21 at J, −1 if <, 0 if equal / warm-up |
| `trend_<tf>_slope` | int8 | +1 if (EMA21[J] − EMA21[J−3]) / ATR14[J] > 0.15, −1 if < −0.15, else 0 (flat) |
| `trend_<tf>_ema50` | int8 | sign(close[J] − EMA50[J]) |
| `trend_<tf>_structure` | int8 | last two swing highs and last two swing lows confirmed by J (k = 2, `engine.pivot_lows`; a swing at p is confirmed when p + 2 closes): +1 if HH and HL, −1 if LH and LL, else 0 |
| `trend_<tf>_strong` | int8 | `stack` if `stack == slope`, else 0 |
| `trend_<tf>_<def>_align` | category | `with` if the trend value equals the trade's `dir`, `against` if it equals −`dir`, `neutral` if 0; `<def>` ∈ stack, slope, ema50, structure, strong |
| `trend_<tf>_atr` | float32 | HTF ATR14 at J ($) |
| `trend_<tf>_slope_atr` | float32 | raw signed (EMA21[J] − EMA21[J−3]) / ATR14[J], the value behind `slope` (multiply by `dir` for "with-trend strength") |
| `trend_<tf>_stack_gap_atr` | float32 | raw signed (EMA9 − EMA21) / ATR14 at J |
| `trend_<tf>_ema50_dist_atr` | float32 | raw signed (close − EMA50) / ATR14 at J |
| `trend_<tf>_sig_e9_atr` | float32 | `dir` × (3m signal close − EMA9[J]) / ATR14[J]; > 0 = signal closed on the trade's side of the HTF EMA9 |
| `trend_<tf>_pb_min9_atr[_L10/_L40]` | float32 | closest approach of the pullback to the HTF EMA9 over the window: min over 3m bars j ∈ [arm − L, sig] of `dir` × (x_j − EMA9) / ATR14, with x_j = 3m low for longs, 3m high for shorts, and EMA9/ATR from the HTF bar complete at bar j's **open**. ≤ 0.10 = reached the EMA9; negative = went through it. No suffix = L 20 |
| `trend_<tf>_pb_min21_atr[_L10/_L40]` | float32 | same vs the EMA21 |
| `trend_<tf>_pb_depth[_L10/_L40]` | category | `beyond21` if an HTF bar that completed inside the window closed beyond the EMA21 against the trade (below for longs, above for shorts); else `ema21` if `pb_min21_atr` ≤ 0.10; else `ema9` if `pb_min9_atr` ≤ 0.10; else `none` |
| `trend_<tf>_pb9[_L10/_L40]` | bool | reached the EMA9 and no HTF close beyond the EMA21 in the window (= depth ∈ {ema9, ema21}). **The trader's idea = `pb9 & trend_<tf>_<def>_align == 'with'`** |
| `trend_<tf>_pb9_fresh[_L10/_L40]` | bool | `pb9`, and before the first EMA9 touch in the window some 3m close was > 0.10 ATR on the trend side of the EMA9 (the pullback started from the trend side inside the window) |

The pullback columns are defined relative to the trade's own direction, not to a trend definition.
Combine them with any `_align` column. For a short in a bearish 15m trend they mean "the rally
reached the 15m EMA9 from below without a 15m close above the EMA21".

**How lookahead was avoided**

- An HTF bar opening at t is complete at t + tf; the 3m signal candle is complete at `sig_ts` + 3 min.
  J = the last HTF bar with t + tf ≤ `sig_ts` + 3 min. `build_features.py` asserts this for every trade,
  and also asserts that the *next* HTF bar closes after the signal close. The fill always comes after
  the signal close (`fill_bar` > `sig`).
- The pullback test for 3m bar j uses the HTF bar complete at j's *open*. That is the live chart test:
  price p touches the forming bar's EMA, α·p + (1−α)·EMA_prev, exactly when it touches EMA_prev.
- "HTF close beyond EMA21" only counts HTF bars that completed inside (window start, signal close].
- Swings are used only once confirmed (p + 2 ≤ J). The slope uses EMA21 values at J and J − 3.
- `agents/trend/check_features.py` re-derives every column for 400 random trades independently
  (pandas resample, naive EMA/ATR recursion, per-trade loops over timestamps): 0 mismatches.

## 7. Engine / spec notes

- I found no engine bug. `make_bars` 15m/30m bars match a pandas resample exactly (open times and
  OHLC; 158,896 / 79,455 bars), and the universe's `sig` index matches `make_bars(m1, 3)`.
- Pandas 3 pitfall for other agents: `pd.to_datetime(epoch_s, unit='s')` gives a seconds-resolution
  index, so `.astype('int64') // 10**9` silently returns ~1 instead of epoch seconds. It broke my
  first checker. Use `(idx - pd.Timestamp('1970-01-01')) // pd.Timedelta(seconds=1)`.
- The conservative ambiguous-fill rule hits with-trend trades more often than counter-trend ones
  (candle_b10 IS 3.2–3.6% vs 2.0–2.7%). Re-scoring those trades (`mid` / `opt`) moves trend
  differences by +0.01–0.02R and changes no conclusion (§5).
- In OOS, 2026 (Jan–Sep) is a weak year for the whole setup in this window (baseline −0.045R at TP
  1R), so any OOS comparison is dominated by the 2025-vs-2026 regime difference.

## 8. Files

- `agents/trend/build_features.py`: builds `features/trend.pkl` end to end (~5 s).
- `agents/trend/check_features.py`: independent re-derivation for 400 random trades.
- `agents/trend/tstats.py`: segment metrics and the session bootstrap.
- `agents/trend/analyze.py [q1|q2|q3|supp|amb|oos|all]`: all CSVs below (~1.5 min). The `amb`
  step imports `agents/timing/evalkit.py` read-only.
- `agents/trend/report_tables.py`: the markdown tables in this report, read from the CSVs.
- `reports/trend_q1_alignment.csv`, `trend_q1_by_year.csv`: Q1, every definition × HTF × align ×
  frame (focus/rest, fixed/trail, candle_b10/pivot, both/long/short), with CIs and differences.
- `reports/trend_q2_pullback.csv`, `trend_q2_by_year.csv`: Q2, every pullback variant.
- `reports/trend_q3_shape.csv`: Q3 lift curves, tail CIs, timing.
- `reports/trend_oos.csv`, `trend_oos_by_year.csv`: OOS for R1–R3 and T.
- `reports/trend_supp_{strength_quintiles,deadzone,windows,dir_year,htf_ladder,pb_distance}.csv`: the
  IS robustness checks cited in §1–2.
- `reports/trend_amb_rates.csv`, `trend_amb_variants.csv`: §5 ambiguous-fill shares and the
  `pess` / `mid` / `opt` re-scored differences with CIs.
