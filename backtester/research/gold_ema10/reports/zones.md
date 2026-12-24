# Zones agent: 15m / 30m supply & demand zones

Scope: the 3m / 10-EMA universe (`output/universe_3m_ema10.pkl`), gross R (no spread). IS = fills
before 2025-01-01 London, OOS = 2025-01-01 → 2026-09-21. Default view is `fixed` + `candle_b10` +
fills 06:00–10:00 London; claims were also checked on `trail`, `pivot` stops, both directions and
by year. CIs are 95% bootstraps by session (`sess_ny`, 2,000 resamples). Everything was ranked on
IS. OOS was computed only for the two configurations in §7, which were chosen before OOS was looked at.

## Answer

1. **Trading only at zones does not beat the baseline or the random walk.** In IS, 79% of
   06–10 trades touch at least one zone (any definition, either timeframe). Those trades match the
   baseline: n = 3,082 (51/month), P(max R ≥ 1) 49.6% (baseline 50.2%, random walk 50%), E[TP1]
   −0.008R [−0.04, +0.03], E[TP2] −0.009R [−0.06, +0.04].
   - **By definition and timeframe:** none beats the baseline by more than noise. The least bad is
     pivot 30m (n = 2,104, E[TP1] +0.028 [−0.01, +0.07]); the worst is base 15m (n = 343, E[TP2]
     −0.135 [−0.27, +0.02]).
   - **15m vs 30m vs both:** within ±0.03R of each other.
   - **Confluence:** more zone sets touched does not help (no dose-response from 0 to 6 sets).
   - **Lookback 10 / 20 / 40 bars:** changes nothing.
   - **Threshold variants:** stronger impulse, longer bases, displacement-filtered OBs and 3- or
     5-bar pivots rescue no definition.
   - **No-zone trades:** setups that touched *no* zone did slightly better: E[TP1] +0.051 (n = 828,
     CI includes 0) in 06–10, and +0.049 [+0.02, +0.08] for the rest of the day. The reversal off a
     zone is not where this setup's edge comes from.
   - **amb_fill guard (§8):** the zone sets' candle_b10 amb_fill share is 2.0–3.3%, against the
     baseline's 3.1%. With ambiguous fills re-scored by the timing agent's `mid` / `opt` treatments,
     every segment-minus-rest difference moves by ≤ 0.02R. None of these results is an artefact
     of the intrabar rule.
2. **Fresh vs retested: no consistent effect, and the one IS winner failed OOS.**
   - Fresh (first touch) is worse than retested for all three 15m sets, about equal for base and OB
     30m, and better only for pivot 30m.
   - Fresh pivot 30m was the best IS subset: n = 764 (12.7/month), P(≥1R) 55.8%, E[TP1] +0.115
     [+0.04, +0.19]. It was positive for longs and shorts, fixed and trail, and in 4 of 5 IS years.
   - Warning signs were already there in IS: it is −0.015 outside 06–10 (n = 3,427), and the 15m
     version shows nothing.
   - **OOS it fails.** n = 270, P(≥1R) 49.6%, E[TP1] −0.007 [−0.12, +0.11]. Longs +0.07, shorts
     −0.09, and 2026 −0.07.
   - It fails on the pivot stop too: +0.081R over the rest IS [−0.00, +0.17], −0.020R OOS. Its
     amb_fill share (2.9%) is at the baseline's level.
3. **Zone stop (beyond the far edge + 0.1 × 3m ATR): don't use it.**
   - It is 5–8× wider than candle_b10: median 4.4–7.5 × ATR, $4–7 vs $0.85 IS.
   - For OB and pivot zones it is within ±0.03R of candle_b10 at TP1. For base zones it is +0.07 to
     +0.13R better in fixed mode (+0.00 to +0.04R in trail), but n is only 202–343, the CIs overlap,
     and base zones have no edge with any stop.
   - The wide stop rarely reaches big multiples before the session ends, so P(≥3R) drops to 12–20%
     (random walk 25%).
   - **The zone stop is immune to the amb_fill rule:** 0.00% ambiguous fills in all six sets, vs
     2–5% for candle_b10. Base-zone trades have fewer ambiguous fills than average (2.0–2.6%), so
     the rule explains only ~0.02–0.03R of their zone-vs-candle gap.
4. **Room to the opposing zone does not predict max R.**
   - **Barrier test:** P(max R ≥ x) is the same whether the nearest alive opposing zone is nearer
     or farther than x R. For OB 15m in 06–10 at x = 2 it is 33.5% (far) vs 33.6% (near). Every
     set × window × x is within ±2.7 pp, with no consistent sign.
   - **Binned room** is U-shaped, not monotonic.
   - **One IS pocket stood out: "open air"** = no alive opposing 30m order block within 10R
     (`zone_ob_30_room_R >= 10`). IS: n = 795 (13/month), E[TP1] +0.129 [+0.06, +0.20]. It was
     positive in all 5 IS years, both directions, fixed and trail, candle_b10 and pivot stops, and
     outside 06–10 (+0.040 [+0.01, +0.07]).
   - It is not a trend proxy. It is independent of the trend agent's HTF-alignment flags (same
     with/against/neutral mix, and the IS edge holds within each). It is not "price at the 24h high"
     either: open-air entries are *further* from the 24h extreme (median 16.8 vs 9.8 ATR).
   - **It is not an amb_fill artefact.** Its candle_b10 amb_fill share is 4.0%, above the
     baseline's 3.1%, so the engine rule slightly *understates* it. With ambiguous fills re-scored,
     its IS lead over the rest grows from +0.157R to +0.175R [+0.10, +0.26].
   - **On the pivot stop (amb ≈ 0) it is weaker in IS:** +0.064R over the rest [−0.02, +0.14]
     fixed, +0.028R [−0.04, +0.09] trail. It is positive in all four direction × mode cells.
   - **OOS on candle_b10 it kept its sign but not its size or significance:** n = 321
     (15.6/month), E[TP1] +0.047 [−0.07, +0.15], E[TP2] +0.159 [−0.01, +0.32], P(≥3R) 32.4%. The
     other OOS trades made −0.026 / +0.013. It was positive in 2025 and 2026, and in 7 of 8
     direction × mode × stop cells at TP1.
   - **OOS on the pivot stop** it beat the rest by +0.163R at TP1 [+0.03, +0.29] in fixed mode, and
     by +0.095R [−0.01, +0.19] in trail. At TP2 the gap is +0.141 (fixed) and −0.011 (trail).
   - Pass it to the synthesis as a low-confidence candidate to combine with other features, not as
     a stand-alone rule.

**Confidence:** every IS effect here is ±0.05–0.13R on n = 300–3,000, about 1–2 standard errors.
Well over 100 segments were tested, so some were bound to look good. Only one OOS interval in this
study excludes 0: open air on the pivot stop, fixed mode, TP1. It does not hold in trail at TP2, and
in IS the pivot stop showed the weakest version of the effect, so I read it as consistent with a
small effect, not as proof. The trader's hypothesis (b), reversals at 15m/30m zones, gets no support
in this data under any of the three mechanical definitions. The median candle_b10 stop is only $0.85
IS ($2.5 OOS), so costs, which we ignored here, will matter.

## 1. IS: zones vs baseline (fixed / candle_b10 / 06:00–10:00)

| segment | n | /mo | P(≥0.5R)% | P(≥1R)% | P(≥1.5R)% | P(≥2R)% | P(≥3R)% | P(≥4R)% | P(≥5R)% | E[TP1] | E[TP1.5] | E[TP2] | E[TP3] | 95% CI E[TP1] | 95% CI E[TP2] | med maxR | med t_max |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| random walk 1/(1+x) | | | 66.7 | 50.0 | 40.0 | 33.3 | 25.0 | 20.0 | 16.7 | 0 | 0 | 0 | 0 | | | | |
| baseline (all trades) | 3910 | 65.2 | 66.3 | 50.2 | 40.6 | 33.6 | 25.5 | 20.3 | 16.8 | +0.004 | +0.016 | +0.007 | +0.021 | [-0.03, +0.04] | [-0.04, +0.05] | 1.01 | 4 |
| no zone touched | 828 | 13.8 | 67.8 | 52.5 | 42.8 | 35.6 | 26.6 | 20.7 | 17.4 | +0.051 | +0.069 | +0.068 | +0.062 | [-0.02, +0.12] | [-0.03, +0.17] | 1.13 | 5 |
| zone_any (any def, any tf) | 3082 | 51.4 | 66.0 | 49.6 | 40.1 | 33.0 | 25.2 | 20.2 | 16.6 | -0.008 | +0.002 | -0.009 | +0.010 | [-0.04, +0.03] | [-0.06, +0.04] | 0.98 | 4 |
| base 15m | 343 | 5.7 | 65.3 | 48.1 | 36.4 | 28.9 | 21.3 | 19.0 | 16.9 | -0.038 | -0.089 | -0.135 | -0.149 | [-0.14, +0.07] | [-0.27, +0.02] | 0.92 | 4 |
| base 30m | 202 | 3.4 | 67.3 | 47.0 | 38.1 | 32.7 | 26.7 | 21.3 | 18.3 | -0.059 | -0.048 | -0.021 | +0.069 | [-0.19, +0.08] | [-0.22, +0.18] | 0.89 | 4 |
| ob 15m | 1377 | 22.9 | 65.4 | 49.2 | 39.2 | 31.9 | 24.5 | 20.0 | 16.5 | -0.015 | -0.020 | -0.044 | -0.017 | [-0.07, +0.04] | [-0.12, +0.04] | 0.96 | 4 |
| ob 30m | 946 | 15.8 | 66.0 | 48.5 | 36.8 | 30.5 | 22.7 | 18.3 | 15.0 | -0.030 | -0.081 | -0.084 | -0.091 | [-0.09, +0.04] | [-0.17, +0.01] | 0.95 | 4 |
| pivot 15m | 2604 | 43.4 | 66.4 | 50.3 | 40.6 | 33.5 | 25.6 | 20.7 | 17.0 | +0.006 | +0.016 | +0.005 | +0.025 | [-0.03, +0.05] | [-0.05, +0.06] | 1.01 | 4 |
| pivot 30m | 2104 | 35.1 | 67.0 | 51.4 | 40.6 | 33.6 | 25.4 | 20.0 | 16.8 | +0.028 | +0.016 | +0.008 | +0.016 | [-0.01, +0.07] | [-0.05, +0.07] | 1.06 | 4 |
| base 15m or 30m | 483 | 8.1 | 67.1 | 48.7 | 38.1 | 30.6 | 23.2 | 19.9 | 17.4 | -0.027 | -0.048 | -0.081 | -0.073 | [-0.12, +0.06] | [-0.21, +0.05] | 0.96 | 4 |
| ob 15m or 30m | 1708 | 28.5 | 65.9 | 49.7 | 39.3 | 32.3 | 24.6 | 20.3 | 16.8 | -0.006 | -0.017 | -0.031 | -0.015 | [-0.05, +0.04] | [-0.10, +0.04] | 0.98 | 4 |
| pivot 15m or 30m | 2904 | 48.4 | 66.4 | 50.2 | 40.4 | 33.3 | 25.4 | 20.3 | 16.7 | +0.004 | +0.009 | -0.002 | +0.016 | [-0.03, +0.04] | [-0.05, +0.05] | 1.01 | 4 |
| any def, 15m | 2808 | 46.8 | 66.1 | 49.5 | 40.1 | 33.1 | 25.2 | 20.4 | 16.8 | -0.009 | +0.002 | -0.008 | +0.009 | [-0.05, +0.03] | [-0.06, +0.04] | 0.98 | 4 |
| any def, 30m | 2289 | 38.1 | 66.8 | 50.8 | 40.1 | 33.2 | 25.3 | 20.1 | 16.7 | +0.015 | +0.002 | -0.006 | +0.012 | [-0.03, +0.06] | [-0.06, +0.05] | 1.04 | 4 |
| 15m and 30m both | 2015 | 33.6 | 67.1 | 50.8 | 40.1 | 33.3 | 25.3 | 20.3 | 17.0 | +0.016 | +0.003 | -0.003 | +0.011 | [-0.03, +0.06] | [-0.07, +0.06] | 1.04 | 4 |

Coverage of IS 06–10 trades: base 15m 8.8%, base 30m 5.2%, OB 15m 35%, OB 30m 24%, pivot 15m
67%, pivot 30m 54%. With 2 bars each side, a 15m pivot candle is a very minor swing: almost every
3m pullback reaches one, which is why "at a pivot zone" is close to the baseline.

**Robustness (IS, 06–10), E[TP1] / E[TP2] (n):**

| segment | candle fixed L | candle fixed S | candle trail L | candle trail S | pivot fixed L | pivot fixed S | pivot trail L | pivot trail S |
|---|---|---|---|---|---|---|---|---|
| baseline | +0.007 / +0.023 (1926) | +0.002 / -0.008 (1984) | +0.019 / +0.051 (3552) | +0.000 / +0.002 (3502) | +0.030 / +0.052 (1926) | +0.004 / +0.009 (1984) | +0.048 / +0.065 (3552) | +0.006 / +0.009 (3502) |
| no zone touched | +0.071 / +0.095 (405) | +0.031 / +0.042 (423) | +0.014 / +0.103 (720) | +0.021 / +0.042 (705) | +0.057 / -0.015 (405) | +0.054 / +0.014 (423) | +0.072 / +0.033 (720) | +0.040 / +0.002 (705) |
| zone_any | -0.010 / +0.004 (1521) | -0.006 / -0.022 (1561) | +0.021 / +0.038 (2832) | -0.005 / -0.008 (2797) | +0.023 / +0.070 (1521) | -0.009 / +0.008 (1561) | +0.042 / +0.073 (2832) | -0.002 / +0.010 (2797) |
| base 15m | -0.053 / -0.092 (152) | -0.026 / -0.168 (191) | +0.082 / +0.122 (294) | -0.041 / -0.133 (363) | +0.039 / +0.162 (152) | -0.047 / +0.158 (191) | +0.088 / +0.209 (294) | -0.022 / +0.074 (363) |
| base 30m | -0.146 / -0.090 (89) | +0.009 / +0.034 (113) | +0.041 / +0.012 (169) | +0.042 / +0.013 (213) | -0.056 / -0.022 (89) | +0.133 / +0.271 (113) | -0.030 / -0.021 (169) | +0.089 / +0.142 (213) |
| ob 15m | -0.015 / -0.032 (654) | -0.015 / -0.054 (723) | +0.007 / +0.011 (1246) | -0.008 / -0.029 (1329) | +0.013 / +0.063 (654) | -0.015 / +0.016 (723) | +0.033 / +0.088 (1246) | +0.001 / +0.023 (1329) |
| ob 30m | -0.026 / -0.067 (460) | -0.033 / -0.099 (486) | -0.011 / -0.022 (889) | +0.003 / -0.011 (889) | -0.009 / +0.077 (460) | -0.031 / -0.062 (486) | +0.027 / +0.078 (889) | -0.021 / -0.036 (889) |
| pivot 15m | +0.003 / +0.013 (1282) | +0.009 / -0.002 (1322) | +0.023 / +0.043 (2422) | +0.007 / +0.012 (2379) | +0.019 / +0.073 (1282) | +0.014 / +0.036 (1322) | +0.030 / +0.065 (2422) | +0.014 / +0.027 (2379) |
| pivot 30m | +0.028 / +0.036 (1054) | +0.028 / -0.020 (1050) | +0.026 / +0.041 (1984) | +0.006 / -0.016 (1903) | +0.031 / +0.101 (1054) | -0.024 / -0.036 (1050) | +0.049 / +0.099 (1984) | -0.017 / -0.026 (1903) |
| pivot 30m fresh | +0.124 / +0.154 (395) | +0.105 / +0.081 (369) | +0.117 / +0.124 (717) | +0.085 / +0.067 (669) | +0.165 / +0.203 (395) | -0.007 / -0.009 (369) | +0.138 / +0.140 (717) | +0.024 / +0.001 (669) |
| open air (ob 30m room ≥ 10R) | +0.170 / +0.154 (400) | +0.088 / +0.071 (395) | +0.136 / +0.164 (796) | +0.081 / +0.090 (710) | +0.090 / +0.087 (400) | +0.046 / +0.058 (395) | +0.083 / +0.103 (796) | +0.010 / -0.027 (710) |

Lookback 10 / 20 / 40 and confluence 0–6 tables are in `agents/zones/tables.md` (T4, T5): no
monotonic pattern, and every row sits within the baseline's noise.

## 2. IS: fresh vs retested (fixed / candle_b10 / 06–10)

| zone set | fresh n | fresh P(≥1R) | fresh E[TP1] [CI] | fresh E[TP2] | retest n | retest P(≥1R) | retest E[TP1] [CI] | retest E[TP2] |
|---|---|---|---|---|---|---|---|---|
| base 15m | 184 | 44.0 | -0.120 [-0.26, +0.03] | -0.169 | 159 | 52.8 | +0.057 [-0.11, +0.21] | -0.095 |
| base 30m | 93 (not ranked) | 47.3 | -0.054 | +0.097 | 109 | 46.8 | -0.064 [-0.24, +0.11] | -0.121 |
| ob 15m | 584 | 48.1 | -0.038 [-0.12, +0.04] | -0.034 | 793 | 50.1 | +0.001 [-0.07, +0.07] | -0.051 |
| ob 30m | 401 | 49.1 | -0.018 [-0.12, +0.07] | -0.103 | 545 | 48.1 | -0.039 [-0.13, +0.05] | -0.070 |
| pivot 15m | 868 | 48.7 | -0.026 [-0.09, +0.04] | +0.005 | 1736 | 51.1 | +0.022 [-0.02, +0.07] | +0.006 |
| pivot 30m | 764 | 55.8 | +0.115 [+0.04, +0.19] | +0.119 | 1340 | 49.0 | -0.021 [-0.07, +0.03] | -0.055 |

Fresh pivot 30m by IS year (E[TP1]): 2020 +0.174, 2021 −0.141, 2022 +0.080, 2023 +0.250,
2024 +0.154 (n = 121–172 per year). Its IS gain is concentrated in zones under 2 h old (+0.181,
n = 381). Outside 06–10 it is −0.015 (n = 3,427).

## 3. IS: threshold sensitivity (fixed / candle_b10 / 06–10, E[TP1] (n))

Decided on IS only (`agents/zones/variants.py`); the main definitions were kept.

| variant | 15m all | 15m fresh | 30m all | 30m fresh |
|---|---|---|---|---|
| base (main: impulse ≥ 1.5 ATR, base ≤ 3 candles) | -0.038 (343) | -0.120 (184) | -0.059 (202) | -0.054 (93) |
| base, impulse ≥ 2.0 ATR | -0.058 (138) | -0.042 (71) | -0.122 (82) | -0.116 (43) |
| base, up to 6 base candles | -0.029 (342) | -0.109 (184) | -0.049 (204) | -0.054 (93) |
| ob (main: any BOS) | -0.015 (1377) | -0.038 (584) | -0.030 (946) | -0.018 (401) |
| ob, BOS bar range ≥ 1 ATR & body ≥ 50% | -0.029 (884) | -0.063 (397) | -0.042 (555) | -0.005 (229) |
| pivot (main: 2 bars each side) | +0.006 (2604) | -0.026 (868) | +0.028 (2104) | +0.115 (764) |
| pivot, 3 bars each side | +0.010 (2276) | +0.001 (777) | +0.006 (1766) | +0.062 (661) |
| pivot, 5 bars each side | +0.031 (1782) | +0.071 (603) | -0.010 (1375) | +0.011 (526) |

The fresh-pivot effect appears only for swings of roughly 60–90 minutes each side (30m × 2, 15m × 5,
30m × 3) and not for smaller or larger ones: a hump rather than a clean trend. With n < 100, the
base variants are not ranked.

## 4. IS: zone stop vs candle_b10 vs pivot (same trades, fixed, 06–10)

| zones | stop | n | med risk (ATR) | P(≥1R)% | P(≥2R)% | P(≥3R)% | E[TP1] [95% CI] | E[TP2] | E[TP3] | amb_fill % |
|---|---|---|---|---|---|---|---|---|---|---|
| base 15m | candle_b10 | 343 | 0.93 | 48.1 | 28.9 | 21.3 | -0.038 [-0.14, +0.07] | -0.135 | -0.149 | 2.6 |
| base 15m | pivot | 343 | 2.53 | 49.6 | 38.2 | 27.4 | -0.009 [-0.11, +0.11] | +0.160 | +0.165 | 0.0 |
| base 15m | zone | 343 | 4.40 | 51.0 | 31.5 | 19.0 | +0.036 [-0.08, +0.15] | +0.081 | +0.045 | 0.0 |
| base 30m | candle_b10 | 202 | 0.91 | 47.0 | 32.7 | 26.7 | -0.059 [-0.19, +0.08] | -0.021 | +0.069 | 2.0 |
| base 30m | pivot | 202 | 2.54 | 52.5 | 37.6 | 29.2 | +0.050 [-0.11, +0.20] | +0.141 | +0.222 | 0.0 |
| base 30m | zone | 202 | 5.10 | 52.5 | 30.7 | 16.8 | +0.072 [-0.09, +0.21] | +0.082 | +0.075 | 0.0 |
| ob 15m | candle_b10 | 1377 | 0.93 | 49.2 | 31.9 | 24.5 | -0.015 [-0.07, +0.04] | -0.044 | -0.017 | 3.2 |
| ob 15m | pivot | 1377 | 2.53 | 49.8 | 33.9 | 24.5 | -0.002 [-0.05, +0.05] | +0.038 | +0.033 | 0.0 |
| ob 15m | zone | 1377 | 4.90 | 47.1 | 29.3 | 18.7 | -0.028 [-0.08, +0.03] | +0.009 | +0.018 | 0.0 |
| ob 30m | candle_b10 | 946 | 0.93 | 48.5 | 30.5 | 22.7 | -0.030 [-0.09, +0.04] | -0.084 | -0.091 | 3.3 |
| ob 30m | pivot | 946 | 2.57 | 48.8 | 32.7 | 23.9 | -0.020 [-0.09, +0.05] | +0.006 | +0.014 | 0.1 |
| ob 30m | zone | 946 | 5.87 | 44.8 | 25.3 | 14.9 | -0.025 [-0.09, +0.05] | -0.020 | -0.026 | 0.0 |
| pivot 15m | candle_b10 | 2604 | 0.94 | 50.3 | 33.5 | 25.6 | +0.006 [-0.03, +0.05] | +0.005 | +0.025 | 3.0 |
| pivot 15m | pivot | 2604 | 2.53 | 50.7 | 34.5 | 25.1 | +0.016 [-0.02, +0.06] | +0.054 | +0.051 | 0.0 |
| pivot 15m | zone | 2604 | 5.94 | 46.1 | 25.0 | 15.1 | -0.005 [-0.04, +0.03] | -0.022 | -0.022 | 0.0 |
| pivot 30m | candle_b10 | 2104 | 0.94 | 51.4 | 33.6 | 25.4 | +0.028 [-0.01, +0.07] | +0.008 | +0.016 | 3.1 |
| pivot 30m | pivot | 2104 | 2.54 | 50.0 | 33.8 | 25.2 | +0.003 [-0.04, +0.05] | +0.032 | +0.055 | 0.0 |
| pivot 30m | zone | 2104 | 7.40 | 44.3 | 22.7 | 12.1 | +0.007 [-0.04, +0.05] | +0.025 | +0.002 | 0.0 |

Trail-mode rows tell the same story (`reports/zones_zone_stop_is.csv`, `tables.md` T6). Median
dollar risk: candle_b10 $0.84–0.91, zone stop $4.0–7.0.

## 5. IS: room to the nearest alive opposing zone (fixed / candle_b10 / 06–10)

Cells: E[TP1] / P(max R ≥ 2) (n). Room is in planned candle_b10 R; 0 = the entry is inside an
alive opposing zone.

| room column | 0 (inside) | (0,1) | [1,2) | [2,3) | [3,5) | [5,10) | [10,20] |
|---|---|---|---|---|---|---|---|
| zone_room_R (all sets) | +0.007 / 34% (3113) | +0.004 / 29% (273) | -0.022 / 29% (182) | -0.019 / 33% (106) | +0.009 / 40% (109) | -0.064 / 26% (94) | +0.212 / 45% (33) |
| zone_base_15_room_R | +0.022 / 31% (229) | -0.013 / 31% (166) | +0.012 / 33% (160) | -0.007 / 28% (141) | -0.134 / 29% (261) | -0.016 / 34% (486) | +0.023 / 35% (2467) |
| zone_base_30_room_R | +0.023 / 37% (172) | +0.143 / 35% (84) | -0.027 / 34% (111) | +0.055 / 41% (91) | -0.072 / 34% (168) | -0.083 / 28% (388) | +0.015 / 34% (2896) |
| zone_ob_15_room_R | +0.026 / 36% (1109) | -0.008 / 32% (524) | -0.009 / 30% (452) | -0.015 / 35% (337) | -0.050 / 31% (482) | -0.043 / 32% (583) | +0.120 / 38% (423) |
| zone_ob_30_room_R | +0.017 / 35% (1062) | +0.011 / 33% (370) | -0.017 / 31% (293) | -0.047 / 34% (279) | -0.112 / 30% (473) | -0.057 / 31% (638) | +0.129 / 37% (795) |
| zone_pivot_15_room_R | +0.003 / 34% (2705) | +0.017 / 30% (350) | -0.020 / 31% (251) | +0.034 / 39% (147) | -0.106 / 33% (208) | +0.059 / 34% (187) | +0.226 / 44% (62) |
| zone_pivot_30_room_R | -0.011 / 33% (2511) | +0.095 / 37% (285) | -0.022 / 30% (223) | -0.116 / 30% (181) | +0.004 / 34% (271) | -0.019 / 32% (259) | +0.267 / 43% (180) |

**Barrier test.** P(max R ≥ x) with the opposing zone at least x R away ("far") vs closer ("near"):

| room column | window | x=1 far / near | x=2 far / near | x=3 far / near |
|---|---|---|---|---|
| zone_room_R | 06-10 | 49.6 (524) / 50.3 (3386) | 34.5 (342) / 33.5 (3568) | 27.5 (236) / 25.4 (3674) |
| zone_room_R | rest of day | 50.1 (2678) / 50.9 (15703) | 33.4 (1890) / 33.4 (16491) | 23.2 (1393) / 24.7 (16988) |
| zone_ob_15_room_R | 06-10 | 49.8 (2277) / 50.8 (1633) | 33.5 (1825) / 33.6 (2085) | 25.5 (1488) / 25.5 (2422) |
| zone_ob_15_room_R | rest of day | 51.1 (11654) / 50.2 (6727) | 33.7 (9904) / 32.9 (8477) | 24.4 (8440) / 24.8 (9941) |
| zone_ob_30_room_R | 06-10 | 49.9 (2478) / 50.8 (1432) | 33.3 (2185) / 33.9 (1725) | 25.6 (1906) / 25.5 (2004) |
| zone_ob_30_room_R | rest of day | 51.0 (12959) / 50.3 (5422) | 33.7 (11659) / 32.8 (6722) | 24.4 (10454) / 24.9 (7927) |
| zone_pivot_15_room_R | 06-10 | 50.2 (855) / 50.2 (3055) | 35.9 (604) / 33.2 (3306) | 25.8 (457) / 25.5 (3453) |
| zone_pivot_15_room_R | rest of day | 50.3 (4307) / 50.9 (14074) | 33.0 (3263) / 33.4 (15118) | 22.9 (2548) / 24.9 (15833) |
| zone_pivot_30_room_R | 06-10 | 50.8 (1114) / 50.0 (2796) | 34.6 (891) / 33.3 (3019) | 27.7 (710) / 25.0 (3200) |
| zone_pivot_30_room_R | rest of day | 50.2 (5532) / 51.0 (12849) | 32.9 (4537) / 33.5 (13844) | 23.1 (3748) / 25.0 (14633) |

If opposing zones capped moves, "near" would sit well below "far". It doesn't: zones inside the
target distance do not stop price reaching it any more often than zones beyond it.

## 6. What went to OOS, and why

Chosen on IS as the only two zone-derived segments that passed the robustness screen (both
directions, both modes, most years):
- **fresh pivot 30m**: `zone_pivot_30 & zone_pivot_30_fresh`. Weak prior: 06–10 only and absent
  on 15m.
- **open air**: `zone_ob_30_room_R >= 10`. Positive all day and in every IS year; 10R was the
  top room bin set before looking at results, not a tuned threshold.

## 7. OOS (2025-01-01 → 2026-09-21), recommended only

**fixed / candle_b10 / 06–10:**

| segment | n | /mo | P(≥0.5R)% | P(≥1R)% | P(≥1.5R)% | P(≥2R)% | P(≥3R)% | P(≥4R)% | P(≥5R)% | E[TP1] | E[TP1.5] | E[TP2] | E[TP3] | 95% CI E[TP1] | 95% CI E[TP2] | med maxR | med t_max |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| random walk 1/(1+x) | | | 66.7 | 50.0 | 40.0 | 33.3 | 25.0 | 20.0 | 16.7 | 0 | 0 | 0 | 0 | | | | |
| baseline (all trades), OOS | 1319 | 63.9 | 66.8 | 49.6 | 40.4 | 35.0 | 25.9 | 20.8 | 16.7 | -0.008 | +0.010 | +0.048 | +0.037 | [-0.06, +0.04] | [-0.03, +0.13] | 0.98 | 5 |
| fresh pivot 30m, IS | 764 | 12.7 | 69.1 | 55.8 | 44.1 | 37.3 | 28.7 | 20.8 | 17.5 | +0.115 | +0.103 | +0.119 | +0.149 | [+0.04, +0.19] | [+0.01, +0.23] | 1.23 | 5 |
| **fresh pivot 30m, OOS** | 270 | 13.1 | 66.3 | 49.6 | 42.6 | 37.4 | 27.8 | 23.3 | 17.8 | -0.007 | +0.065 | +0.122 | +0.111 | [-0.12, +0.11] | [-0.05, +0.30] | 0.97 | 5 |
| rest of trades, OOS | 1049 | 50.8 | 66.9 | 49.6 | 39.8 | 34.3 | 25.5 | 20.1 | 16.4 | -0.009 | -0.004 | +0.030 | +0.018 | [-0.06, +0.05] | [-0.06, +0.12] | 0.99 | 5 |
| open air, IS | 795 | 13.2 | 69.7 | 56.5 | 44.7 | 37.1 | 28.9 | 22.6 | 18.9 | +0.129 | +0.116 | +0.113 | +0.157 | [+0.06, +0.20] | [+0.01, +0.21] | 1.25 | 4 |
| **open air, OOS** | 321 | 15.6 | 68.2 | 52.3 | 44.5 | 38.6 | 32.4 | 26.8 | 21.8 | +0.047 | +0.114 | +0.159 | +0.296 | [-0.07, +0.15] | [-0.01, +0.32] | 1.21 | 6 |
| rest of trades, OOS | 998 | 48.4 | 66.3 | 48.7 | 39.1 | 33.8 | 23.8 | 18.8 | 15.0 | -0.026 | -0.023 | +0.013 | -0.046 | [-0.08, +0.03] | [-0.08, +0.10] | 0.95 | 5 |

**OOS robustness, E[TP1] / E[TP2] (n):**

| segment | candle fixed L | candle fixed S | candle trail L | candle trail S | pivot fixed L | pivot fixed S | pivot trail L | pivot trail S |
|---|---|---|---|---|---|---|---|---|
| baseline | +0.020 / +0.083 (665) | -0.037 / +0.014 (654) | +0.022 / +0.075 (1219) | -0.044 / +0.012 (1192) | -0.021 / -0.081 (665) | +0.024 / +0.051 (654) | +0.001 / -0.020 (1219) | +0.041 / +0.031 (1192) |
| fresh pivot 30m | +0.070 / +0.268 (142) | -0.094 / -0.039 (128) | +0.082 / +0.188 (255) | -0.093 / -0.075 (227) | +0.056 / +0.065 (142) | -0.094 / -0.086 (128) | +0.051 / +0.037 (255) | -0.013 / -0.048 (227) |
| open air | +0.073 / +0.190 (179) | +0.014 / +0.120 (142) | +0.029 / +0.096 (342) | -0.010 / +0.106 (293) | +0.128 / +0.096 (179) | +0.120 / +0.084 (142) | +0.094 / +0.029 (342) | +0.087 / -0.040 (293) |

**OOS by year (fixed / candle_b10 / 06–10), E[TP1] / E[TP2] (n):** fresh pivot 30m: 2025 +0.041 /
+0.176 (148), 2026 −0.066 / +0.057 (122). Open air: 2025 +0.050 / +0.114 (202), 2026 +0.042 /
+0.235 (119); the remaining trades made +0.005 / +0.057 in 2025 and −0.069 / −0.048 in 2026.
Full rows are in `tables.md` T12.

Verdict: **fresh pivot 30m fails OOS** at TP1 and on the short side. **Open air keeps its sign**
in both years and in almost every cell, but at about a third of its IS size at TP1 on candle_b10.
No candle_b10 OOS CI excludes 0 (the pivot-stop check is in §8).

## 8. amb_fill guard

The engine scores a 1m fill bar that also touches the stop as −1R with max R 0 (`amb_fill`). It
hits 3–5% of candle-type trades, and its share varies by context, so candle-stop differences below
~0.04R can be artefacts. Three checks follow (`agents/zones/amb_check.py`; full tables in
`agents/zones/amb_tables.md`, numbers in `reports/zones_amb.csv`):
1. the amb_fill share of each segment next to the baseline's;
2. a re-score with the timing agent's treatments (`agents/timing/evalkit.py`, imported read-only):
   - `pess` = engine rule;
   - `mid` = open-high-low-close path heuristic;
   - `opt` = every ambiguous fill removed;
3. the pivot stop, where amb ≈ 0.

**amb_fill share, IS, 06–10** (%):

| segment | n | candle_b10 fixed | candle_b10 trail | pivot fixed | zone stop fixed |
|---|---|---|---|---|---|
| baseline | 3910 | 3.12 | 4.99 | 0.05 | |
| no zone touched | 828 | 3.38 | 4.91 | 0.12 | |
| zone_any | 3082 | 3.05 | 5.01 | 0.03 | |
| base 15m / 30m | 343 / 202 | 2.62 / 1.98 | 3.65 / 2.62 | 0.00 / 0.00 | 0.00 / 0.00 |
| ob 15m / 30m | 1377 / 946 | 3.20 / 3.28 | 4.97 / 4.44 | 0.00 / 0.11 | 0.00 / 0.00 |
| pivot 15m / 30m | 2604 / 2104 | 2.96 / 3.14 | 5.04 / 4.97 | 0.04 / 0.05 | 0.00 / 0.00 |
| pivot 30m fresh | 764 | 2.88 | 4.83 | 0.00 | |
| open air | 795 | 4.03 | 6.18 | 0.00 | |

**Segment − rest, candle_b10 fixed, IS, 06–10, under pess / mid / opt** (95% CI of `mid`):

| segment | TP1: pess / mid / opt [CI] | TP2: pess / mid / opt [CI] |
|---|---|---|
| no zone touched | +0.058 / +0.065 / +0.064 [-0.02, +0.14] | +0.078 / +0.080 / +0.084 [-0.03, +0.19] |
| base 15m | -0.046 / -0.060 / -0.054 [-0.18, +0.06] | -0.155 / -0.168 / -0.165 [-0.32, -0.01] |
| base 30m | -0.067 / -0.074 / -0.081 [-0.21, +0.07] | -0.029 / -0.033 / -0.042 [-0.23, +0.18] |
| ob 15m | -0.030 / -0.034 / -0.030 [-0.10, +0.03] | -0.078 / -0.080 / -0.080 [-0.18, +0.01] |
| ob 30m | -0.045 / -0.047 / -0.044 [-0.13, +0.03] | -0.120 / -0.124 / -0.122 [-0.23, -0.03] |
| pivot 15m | +0.005 / -0.000 / -0.001 [-0.07, +0.07] | -0.005 / -0.007 / -0.010 [-0.10, +0.08] |
| pivot 30m | +0.052 / +0.056 / +0.054 [-0.01, +0.12] | +0.002 / +0.006 / +0.002 [-0.08, +0.10] |
| pivot 30m fresh | +0.137 / +0.142 / +0.138 [+0.07, +0.22] | +0.139 / +0.145 / +0.140 [+0.03, +0.26] |
| open air | +0.157 / +0.175 / +0.175 [+0.10, +0.26] | +0.133 / +0.152 / +0.150 [+0.03, +0.28] |

**Recommended segments on the pivot stop**, segment − rest (95% CI), 06–10:

| segment | sample | mode | n | TP1 | TP2 |
|---|---|---|---|---|---|
| pivot 30m fresh | IS | fixed | 764 | +0.081 [-0.00, +0.17] | +0.087 [-0.03, +0.20] |
| pivot 30m fresh | IS | trail | 1386 | +0.070 [+0.01, +0.14] | +0.045 [-0.04, +0.13] |
| pivot 30m fresh | OOS | fixed | 270 | -0.020 [-0.15, +0.11] | +0.011 [-0.18, +0.20] |
| pivot 30m fresh | OOS | trail | 482 | +0.000 [-0.11, +0.10] | -0.011 [-0.16, +0.14] |
| open air | IS | fixed | 795 | +0.064 [-0.02, +0.14] | +0.053 [-0.06, +0.18] |
| open air | IS | trail | 1506 | +0.028 [-0.04, +0.09] | +0.006 [-0.09, +0.10] |
| open air | OOS | fixed | 321 | +0.163 [+0.03, +0.29] | +0.141 [-0.04, +0.33] |
| open air | OOS | trail | 635 | +0.095 [-0.01, +0.19] | -0.011 [-0.16, +0.14] |

The candle_b10 OOS differences under `mid` / `opt` are within 0.01R of `pess` for both segments
(open air fixed TP1: +0.073 / +0.071 / +0.071). Reading: no zone result, positive or negative,
comes from the amb_fill rule. Zone and pivot stops are essentially immune (≤ 0.12%). Open air is
the only segment that stays positive on both stops in both samples. Its TP1 lead over the rest
depends on the stop and the sample (+0.03 to +0.18R). Of its four OOS cells (candle_b10 / pivot ×
fixed / trail), only one has a CI that excludes 0.

## 9. Definitions

All zones are built on `engine.make_bars(m1, 15)` and `make_bars(m1, 30)`, with ATR14 = `engine.atr`
of that timeframe. Demand zones are built directly. Supply zones are built as demand zones on
`engine.mirror_bars` (prices negated, high↔low swapped) and mapped back, so both sides share one
code path.

- **base** (base + impulse). *Small* candle: body ≤ 50% of range and range ≤ 1.0 × ATR14 of the
  bar before it. *Impulse*: range ≥ 1.5 × ATR14 (bar before), body ≥ 60% of range, bullish
  (demand) / bearish (supply), closing above the base's high (demand) / below its low (supply).
  The base is the 1–3 small candles immediately before the impulse (the last 3 if more precede it).
  Zone = the base's lowest low → highest high, wicks included. Created at the impulse close.
- **ob** (order block). Swing highs as `engine.pivot_lows(-h, 2)`: high ≥ the 2 bars before and
  > the 2 after, known at the close of pivot + 2. The most recent known swing high stays "current"
  until the next one is known. Break of structure = the first bar closing above the current swing
  high. OB = the last bearish candle (close < open) at or before the lowest low between the swing
  high and the BOS bar. Zone = that candle's low → high. Created at the BOS close. Supply mirrors
  this (swing low, bullish candle).
- **pivot**. The candle at a confirmed swing low (`engine.pivot_lows(l, 2)`: low ≤ the 2 bars
  before, < the 2 after) → demand; at a swing high → supply. Zone = that candle's low → high.
  Created at the close of pivot + 2.
- **Lifecycle.** A zone is usable from the first 3m bar that opens at or after its creating bar's
  close. It dies at the close of the first later bar of its own timeframe that closes below its
  bottom (demand) / above its top (supply). There is no other expiry.
- **Visits / fresh.** Counted on the zone's own timeframe. Visit #1 is the first bar after
  creation whose range reaches the zone (low ≤ top for demand). A new visit starts at each bar that
  reaches the zone when the previous bar of that timeframe traded entirely on the near side of it.
  The trade's visit number is the visit containing the last touching 3m bar in the window. Fresh =
  visit #1.
- **Trade interaction** (long; shorts mirror). Window = 3m bars `max(arm − L, 0) … sig`, with
  L = 20 (default), 10 or 40. A demand zone counts when:
  1. it is alive at the open of the signal bar;
  2. some window bar that opened after the zone's creation has low ≤ zone top;
  3. the signal bar closes above the zone top.

  Wicks through the zone's bottom are allowed (only a close of its own timeframe kills a zone). If
  several zones of one set count, the **primary** zone is the deepest one reached: lowest bottom
  for longs, highest top for shorts. The per-set descriptors and the zone stop refer to it.
- **Room.** Zones considered are opposing zones (supply for a long) alive at the signal bar's close,
  whose far edge is beyond the planned entry (signal high for longs / low for shorts).
  Room = max(near edge − entry, 0), measured to the nearest such zone. It is expressed in planned
  candle_b10 risk (entry − (signal low − 0.1 × ATR), both known at the signal close) and in 3m
  ATR14 at the signal. The search is limited to 20 × max(risk, ATR) above the entry; both measures
  are capped at 20.
- **Zone stop.** Long: primary zone bottom − 0.10 × `atr_sig`; short: top + 0.10 × `atr_sig`.
  Simulated with `engine.simulate_outcomes` from the actual fill: m1 for longs, `mirror_m1` with
  negated prices for shorts.

## 10. Feature table `features/zones.pkl`

Indexed by `trade_id`, 109,297 rows (every trade, all modes, both directions), 107 columns.
For each set `zone_<def>_<tf>` (def ∈ base / ob / pivot, tf ∈ 15 / 30):

| column | type | meaning |
|---|---|---|
| `zone_<def>_<tf>` | bool | touched with the default window [arm−20, sig] (definition in §9) |
| `zone_<def>_<tf>_lb10`, `_lb40` | bool | same with windows [arm−10, sig] and [arm−40, sig] |
| `_n` | int | number of zones of the set touched (0 if none) |
| `_zone_id` | int | `zone_id` of the primary zone in `agents/zones/zones_<def>_<tf>.pkl` (−1 if none) |
| `_fresh` | bool | primary zone's current visit is #1 (False also when not touched) |
| `_touch_num` | float | visit number (NaN if not touched) |
| `_depth` | float | penetration of the window's extreme into the primary zone as a fraction of its height (long: (top − lowest low)/height). > 1 = wicked through the far edge |
| `_height_atr` | float | zone height / ATR14 of its own timeframe at the creating bar |
| `_age_h` | float | hours from zone creation to the open of the last touching 3m bar |
| `_lag_bars` | float | 3m bars from the last touching bar to the signal bar |
| `_top`, `_bot` | float | primary zone edges (real prices) |
| `_stop` | float | zone stop price (long `_bot` − 0.1 ATR, short `_top` + 0.1 ATR); NaN if not touched |
| `_room_R`, `_room_atr` | float | room to the nearest alive opposing zone of this set (§9), capped at 20 |

Aggregates: `zone_any` / `zone_any_lb10` / `zone_any_lb40` (any set touched), `zone_confluence`
(number of the 6 sets touched, 0–6), `zone_n_defs` (definitions touched on either timeframe, 0–3),
`zone_15_any`, `zone_30_any`, `zone_both_tf`, `zone_any_fresh` (any primary zone fresh),
`zone_room_R` / `zone_room_atr` (minimum over the 6 sets; dominated by pivot zones and 0 for 78% of
trades, so prefer the per-set columns). The OOS-tested segments are `zone_pivot_30 &
zone_pivot_30_fresh` and `zone_ob_30_room_R >= 10`.

**Zone lists** `agents/zones/zones_<def>_<tf>.pkl`, one row per zone:
- identity: `zone_id`, `side` (+1 demand / −1 supply), `defn`, `tf`;
- HTF bar indices into `make_bars(m1, tf)`: `bar_def0` (first defining bar), `bar_create`,
  `bar_kill` (−1 = alive at the end of the data);
- geometry: `top`, `bottom`, `height`, `height_atr`;
- times in epoch s UTC: `def_ts` (open of the first defining bar), `created_ts` (close of the
  creating bar, when the zone becomes usable), `killed_ts` (close of the killing bar, NaN if never);
- 1m row numbers into `load_m1()`: `row_create`, `row_kill`;
- for display and duration: `created_lon`, `killed_lon` (London 'YYYY-MM-DD HH:MM'), `life_h`.

Zone counts: base 2,984 / 1,511, ob 13,220 / 6,688, pivot 42,920 / 21,559 (15m / 30m, both
sides). For drawing on the chart, a zone spans `def_ts` → `killed_ts` (or the end of the data),
and is live from `created_ts`.

**Zone-stop outcomes** `agents/zones/zone_stop_outcomes.pkl`: same layout as the engine's
outcomes (`trade_id, stop_type = 'zone_<def>_<tf>', stop_px, risk, risk_atr` + `OUTCOME_COLS`).
There is one row per trade × set, only where that set was touched.

## 11. How lookahead was avoided

- A zone becomes usable only from the first 3m bar that opens at or after the close of the HTF bar
  that completes it (1m row ≥ `i1` of that bar). 15m and 30m boundaries are always 3m boundaries
  (checked), so no partially formed HTF bar is ever used. Pivots are confirmed 2 bars after the
  pivot, and the OB's swing high is known only 2 bars after it.
- Kills happen only at HTF closes. A zone must be alive at the signal bar's open. A kill at the
  signal's own close would contradict condition 3 (the signal closing beyond the zone), so the
  zone is alive at the signal close too.
- Touches count only from 3m bars that opened after creation. Visit numbers use closed HTF bars
  plus the fact that the current bar touched, which is known at the touching 3m bar's close.
- Room uses zones alive at the signal close, the planned entry and the planned stop. The fill
  price (which can gap) is not used.
- ATR thresholds use the ATR of the bar before the candle being judged.
- `agents/zones/check_zones.py` re-derives everything with plain loops on real (un-mirrored)
  prices, using timestamps instead of 1m row numbers:
  - zone lists over 12,000 HTF bars per set match the builder exactly (226–3,370 zones per set),
    with 0 kill mismatches in 1,665 sampled kills;
  - 400 random trades × 6 sets have 0 mismatches in touch flag, primary zone, zone count, visit
    number and room.

## 12. Engine / spec notes

- I found no engine bug. Stops, fills and outcomes were used as-is. The zone stop reuses
  `simulate_outcomes` with the SPEC's mirroring pattern.
- **Wide stops and the random-walk yardstick.** 1/(1+x) assumes unlimited time. With eod
  measurement, a stop 6× wider needs a 6× bigger move to reach the same R before the session ends,
  so wide-stop hit rates fall below 1/(1+x) at x ≥ 2 by construction. Compare stops of very
  different widths on expectancy at matched horizons, not against the curve.
- **The conservative intrabar rule costs candle_b10 roughly 0.02–0.05R** against wider stops at
  zones: 2–5% `amb_fill` full losses, vs ~0% for pivot and zone stops. This slightly flatters the
  wider stops in §4. It does not drive any zone-vs-rest difference: the shares are close to the
  baseline's, and re-scoring moves the differences by ≤ 0.02R (§8).

## Files

- `agents/zones/zonelib.py`: zone definitions, lifecycle, touch/visit/room search.
- `agents/zones/build_features.py`: regenerates the zone lists, `features/zones.pkl` and
  `zone_stop_outcomes.pkl` (~20–75 s).
- `agents/zones/check_zones.py`: naive cross-checks (all pass).
- `agents/zones/stats.py`: segment stats and session bootstrap.
- IS exploration: `agents/zones/explore.py`, `explore2.py`, `variants.py`.
- `agents/zones/analyze.py`: the final tables, written to `agents/zones/tables.md` (T1–T12).
- `agents/zones/amb_check.py`: the amb_fill guard (§8), written to `agents/zones/amb_tables.md`.
  It imports `agents/timing/evalkit.py` read-only.
- CSVs:
  - `reports/zones_segments.csv`: every table row with its full metrics;
  - `reports/zones_robustness_is.csv` and `zones_robustness_oos.csv`;
  - `reports/zones_zone_stop_is.csv`;
  - `reports/zones_room_is.csv`;
  - `reports/zones_amb.csv`: amb_fill shares, the three treatments and the pivot-stop checks.
