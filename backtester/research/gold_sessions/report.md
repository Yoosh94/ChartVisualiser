# Gold session relationships: Asia, London, New York

XAU/USD (Dukascopy bid, 1-minute bars), 2020-01-02 → 2026-09-18: 1,734 trading days (the partial 2026-09-21 session is dropped). All times are London time. A trading day is the gold session that closes 17:00 New York.

- **Sessions** (London clock): **Asia** from the day's open (23:00; 22:00 in the US/UK clock-change weeks) to 07:00 · **London** 07:00–13:00 · **New York** 13:00 to the close (22:00; 21:00 in those weeks).
- **State of a session**, from its own 1m bars. ER = |close − open| / range (how directional); RR = range ÷ the median range of the same session over the previous 20 days (how big, relative to recent days). **Trend up / down**: ER ≥ 0.6 and RR ≥ 0.8 · **Consolidation**: RR < 0.8 and ER < 0.4 · **Two-way**: RR ≥ 1.0 and ER < 0.3 (wide, but closed near its open) · **Mixed**: everything else. "Trend" without a direction means up or down.
- **How to read the numbers**: "24% vs 17%" = probability after the condition vs on an average day. **Lift** = the ratio (1.00 = the condition tells you nothing). "Predictive" = the first session finishes before the second starts; "descriptive" = looking back at sessions that had already happened.

## Bottom line

1. **What one session did says little about what the next session will do.** A trending session barely changes the odds that the next one trends: 24.2% vs 23.6% (Asia → London), 26.2% vs 28.0% (London → NY), 26.7% vs 26.2% (NY → next Asia). London's state and New York's state are statistically unrelated (p = 0.510), and knowing Asia as well doesn't help (p = 0.993).
2. **What does carry over is the size of the move, not whether it trended or which way.** Quiet follows quiet and wide follows wide: the correlation of relative range between consecutive sessions is 0.39 (Asia → London), 0.25 (London → NY) and 0.37 (NY → next Asia), in both halves of the data. In state terms: after a consolidating session the next one consolidates about 1.3–1.4× as often as usual (NY consolidation → next Asia consolidation 24.1% vs 17.2%), and after a trending or two-way session the next one is less likely to be quiet and more likely to be two-way.
3. **Trend direction does not carry into the next session.** When two sessions in a row both trend, they go the same way about half the time: Asia → London 51%, London → NY 55%, NY → next London 55%. Two modest leans: the next Asia session tends to fade New York (same direction only 41%; after a NY down-trend Asia trends up 21.8% vs 17.0%), and Asia and New York on the same day tend to agree (62% same direction when both trend).
4. **Level breaks are geometry, not momentum.** After a trending session the next session trades beyond its extreme in the trend direction 80% (London after Asia) and 86% (NY after London) of the time, but the distance from the next session's open to that extreme predicts 75% and 84% on any day, and the next session closes beyond the trending session's close only 51% / 52% of the time.
5. **Confidence.** 18 of the 180 predictive cells meet the consistency rule (lift ≥ 1.2 or ≤ 0.8 with n ≥ 100, the same way in 2020–22, in 2023–26 and with the core-hours windows). With the sessions made unrelated (by shifting one series in time) the same rule flags 5.3 on average (95th percentile 10), so the list is real as a whole but roughly 30% of it could be luck. The size/consolidation carry-over is the part to trust; the directional leans are weaker.

**What this means in practice** (a reading of the numbers above, not a tested strategy):

- Don't expect a trend day to follow a trend session, or a trend to continue into the next session, because the last session trended: the odds hardly move.
- Do expect the *size* to carry: after a quiet session, the next one is more likely quiet too; after a wide or two-way session, the next one is more likely wide. That is information for targets and stop distances rather than for direction.
- After a New York sell-off, the next Asia session is not more likely to keep selling; if anything it bounces.
- A prior session's high or low that the next session opens next to gets taken out most of the time, but whether the next session then closes further in that direction than the prior session closed is close to a coin flip.

## The trader's questions

### 1. If New York is a trending session, what do Asia and London do?

**The next day (predictive).** After a trending NY session (n = 464):

- **Next Asia**: trends 26.7% vs 26.2% on an average day, consolidates 13.4% vs 17.2%, two-way 15.1% vs 11.0%, mixed 44.8% vs 45.6%. So a NY trend does not make the next Asia trend more often; it makes it a little less likely to be quiet and more likely to be wide and two-sided. The two-way lean held in both halves and in core hours (2020–22: 16.2% vs 10.8%; 2023–26: 14.3% vs 11.1%; core hours: 14.3% vs 11.4%).
- **Next London**: trends 25.2% vs 23.8%, consolidates 16.2% vs 18.8%, two-way 14.2% vs 11.9%. None of these passes the consistency rule (the two-way lean fails in core hours: 11.6% vs 12.0%).
- **Direction**: after a NY up-trend the next Asia trends up 12.9% vs 17.0% and down 10.5% vs 9.2%; after a NY down-trend it trends up 21.8% vs 17.0% and down 8.8% vs 9.2%. On days when both trend, Asia goes NY's way 41.1% of the time (49.0% expected; n = 124). The "NY down → Asia up" cell held in both halves and in core hours (2020–22: 19.3% vs 14.5%; 2023–26: 23.4% vs 18.9%; core hours: 18.1% vs 15.0%) but rests on 47 days: a lean, not a rule.

**The same day (descriptive: Asia and London had already happened).** On NY trend days Asia had trended 26.9% vs 26.2% and consolidated 17.7% vs 17.2%; London had trended 22.6% vs 24.1% and consolidated 15.9% vs 17.7%. No real difference. The one same-day link is direction between Asia and NY: on NY up-trend days Asia had trended up 20.2% vs 17.0%, on NY down-trend days Asia had trended down 12.5% vs 9.2% (the Asia → NY continuation in section 5).

### 2. If Asia is a trending session, what does London do?

After a trending Asia (n = 450) London trends 24.2% vs 23.6%, consolidates 15.3% vs 18.8%, two-way 14.0% vs 12.2%, mixed 46.4% vs 45.4%. On days both trend, London goes Asia's way 51.4% (50.9% expected): no follow-through.

- **Asia up-trend** (n = 292): London trends 20.9% vs 23.6%, consolidates 17.5% vs 18.8%; nothing notable.
- **Asia down-trend** (n = 158): London is rarely quiet (consolidates 11.4% vs 18.8%) and more often two-way (17.1% vs 12.2%); both held in both halves and core hours. London also trends *up* 18.4% vs 13.5%, which held in both halves but not in core hours (10.4% vs 13.6%), so it belongs to the 06:00–08:00 handover rather than to "London"; don't lean on it.
- **Levels**: after an Asia up-trend London trades above the Asia high 80.5% of the time (52.0% on an average day, but 76.3% expected just from where London opens) and closes above Asia's close 52.1% (52.9% on an average day).

### 3. If London is a trending session, what does New York do?

After a trending London (n = 400) NY trends 26.2% vs 28.0%, consolidates 17.8% vs 18.5%, two-way 12.2% vs 11.5%. The whole London → NY table is indistinguishable from no relationship (p = 0.510; 2020–22 p = 0.701, 2023–26 p = 0.658). When both trend, NY goes London's way 55.2% (50.2% expected, n = 105; within noise).

- **Levels**: after a London up-trend NY trades above the London high 85.6% (expected from the geometry alone: 85.2%) and closes above London's close 50.7% (50.1% on an average day).
- **After a two-way London**, NY consolidates less (13.4% vs 18.5%; both halves and core). When NY then trends, it goes against London's late swing 76% of the time (n = 63; i.e. it follows London's final leg back towards its open), but with the core-hours windows that falls to 53%, so it is a 12:00–13:30 handover effect, not a London one.

### 4. If New York is a consolidating session, what do Asia and London do?

**The next day (predictive).** After a consolidating NY (n = 307):

- **Next Asia** consolidates 24.1% vs 17.2% (lift 1.40), is two-way only 6.5% vs 11.0%, trends 21.2% vs 26.2%. Held in both halves and in core hours (2020–22: 28.4% vs 18.9%; 2023–26: 20.5% vs 15.9%; core hours: 21.5% vs 16.4%). This is the strongest state-to-state link in the study.
- **Next London** consolidates 24.1% vs 18.8% (lift 1.28; 2020–22: 23.4% vs 19.9%; 2023–26: 24.7% vs 17.8%; core hours: 23.5% vs 18.2%), trends 22.1% vs 23.8%.

**The same day (descriptive).** On NY consolidation days London had consolidated 21.2% vs 17.7% (both halves) and Asia 20.5% vs 17.2% (only in 2020–22: 26.2% vs 18.7%, then 15.7% vs 16.0%).

### 5. The rest of what repeats

- **Quiet Asia → quiet London**: consolidation 24.8% vs 18.8% (lift 1.32), two-way only 7.1% vs 12.2%. **Quiet London → quiet NY**: 22.1% vs 18.5% (lift 1.19; both halves, a little under the 1.2 bar).
- **Two-way Asia → active London**: London consolidates only 8.4% vs 18.8% and is two-way 17.3% vs 12.2%.
- **Asia and NY agree on direction**: when both trend they go the same way 61.6% (51.1% expected, n = 125); 2020–22 54.3%, 2023–26 65.8%, core hours 61.8%. Weaker in the first half. One plausible reading (not tested here) is days dominated by a single macro story that both sessions trade.
- **(Asia, London) together → NY**: no combination of Asia and London states with n ≥ 40 changes NY's odds beyond noise (4-state grid p = 0.993; 5-state grid p = 0.980). Table 6 below.

### 6. Two-way sessions and reversals

A two-way session is a reversal inside the session (a wide range that closed near its open). Two questions:

- *After a trend, does a two-way next session first push on in the trend direction and then reverse (a failed continuation)?* Asia → London 65% vs 51% expected (n = 63; core hours 44% vs 50%); London → New York 43% vs 52% expected (n = 49; core hours 44% vs 50%); New York → next trading day's Asia 49% vs 50% expected (n = 70; core hours 55% vs 50%); New York → next trading day's London 48% vs 51% expected (n = 66; core hours 54% vs 50%). Small samples and no pattern that repeats across pairs or window definitions.
- *After a two-way session, does the next session's trend follow its late swing?* (late swing = from the first extreme to the second, e.g. high first, then low = late swing down; about 50% expected.) Asia → London 44% (n = 50; core 44%); London → New York 24% (n = 63; core 47%); Asia → New York 42% (n = 52; core 57%); New York → next trading day's Asia 43% (n = 51; core 62%); New York → next trading day's London 50% (n = 46; core 60%). Only London → NY stands out, and only with the default windows (section 3).

### 7. Levels: does the next session take out the previous session's high / low?

On an average day, and after each state of the earlier session. "geo" = the rate you would expect just from where the later session opens relative to the earlier session's high and low (in units of its usual range): when the observed rate is close to geo, the state adds nothing beyond the distance.

**London vs the Asia range**

| Earlier session was | n | Above its high | Below its low | Both | Neither | Closes above its close |
|---|---|---|---|---|---|---|
| Any (average day) | 1714 | 52.0% | 45.3% | 10.9% | 13.5% | 52.9% |
| Trend up | 292 | 80.5% (geo 76%) | 13.4% (geo 14%) | 7.2% (geo 6%) | 13.4% (geo 15%) | 52.1% |
| Trend down | 158 | 13.3% (geo 16%) | 80.4% (geo 74%) | 7.0% (geo 7%) | 13.3% (geo 13%) | 50.6% |
| Consolidation | 294 | 54.8% (geo 59%) | 59.9% (geo 62%) | 21.8% (geo 21%) | 7.1% (geo 7%) | 53.4% |
| Two-way | 191 | 44.5% (geo 38%) | 41.4% (geo 36%) | 4.7% (geo 5%) | 18.8% (geo 24%) | 51.8% |
| Mixed | 779 | 50.1% (geo 51%) | 45.6% (geo 47%) | 10.4% (geo 11%) | 14.8% (geo 13%) | 53.7% |
| Trend (either) | 450 | 56.9% (geo 55%) | 36.9% (geo 35%) | 7.1% (geo 7%) | 13.3% (geo 14%) | 51.6% |

**New York vs the London range**

| Earlier session was | n | Above its high | Below its low | Both | Neither | Closes above its close |
|---|---|---|---|---|---|---|
| Any (average day) | 1658 | 65.0% | 61.5% | 29.6% | 3.1% | 50.1% |
| Trend up | 229 | 85.6% (geo 85%) | 32.8% (geo 35%) | 23.6% (geo 23%) | 5.2% (geo 3%) | 50.7% |
| Trend down | 171 | 24.6% (geo 28%) | 86.6% (geo 82%) | 17.0% (geo 17%) | 5.8% (geo 4%) | 46.2% |
| Consolidation | 294 | 78.6% (geo 77%) | 69.0% (geo 73%) | 47.6% (geo 47%) | 0.0% (geo 0%) | 53.7% |
| Two-way | 201 | 59.7% (geo 56%) | 58.2% (geo 56%) | 20.9% (geo 21%) | 3.0% (geo 5%) | 53.7% |
| Mixed | 763 | 64.1% (geo 65%) | 62.4% (geo 62%) | 29.6% (geo 30%) | 3.1% (geo 3%) | 48.4% |
| Trend (either) | 400 | 59.5% (geo 61%) | 55.8% (geo 55%) | 20.8% (geo 20%) | 5.5% (geo 4%) | 48.8% |

**New York vs the Asia range**

| Earlier session was | n | Above its high | Below its low | Both | Neither | Closes above its close |
|---|---|---|---|---|---|---|
| Any (average day) | 1658 | 64.6% | 58.6% | 26.2% | 3.1% | 50.8% |
| Trend up | 282 | 80.1% (geo 79%) | 37.6% (geo 37%) | 19.9% (geo 21%) | 2.1% (geo 4%) | 53.5% |
| Trend down | 153 | 34.6% (geo 34%) | 74.5% (geo 75%) | 15.0% (geo 17%) | 5.9% (geo 5%) | 47.7% |
| Consolidation | 285 | 69.5% (geo 71%) | 68.8% (geo 70%) | 38.6% (geo 39%) | 0.4% (geo 0%) | 49.1% |
| Two-way | 185 | 57.3% (geo 58%) | 50.3% (geo 51%) | 14.6% (geo 18%) | 7.0% (geo 6%) | 49.7% |
| Mixed | 753 | 64.8% (geo 65%) | 61.4% (geo 61%) | 29.1% (geo 27%) | 2.9% (geo 3%) | 51.4% |
| Trend (either) | 435 | 64.1% (geo 63%) | 50.6% (geo 51%) | 18.2% (geo 19%) | 3.4% (geo 5%) | 51.5% |

Useful as they stand (e.g. after a consolidating London, NY takes out both sides 47.6% of the time and stayed inside it on 0 of 294 days), but every row with n ≥ 150 is within 7 percentage points of what the distance alone predicts (the largest gap: London vs Asia after a two-way session, "above high" 44.5% vs geo 37.8%, which fits the wider ranges that follow a wide session), and "closes above its close" stays near 50% whatever the earlier session did. Direction-adjusted versions (break / close with the trend) are in `results.json` → `levels`.

### 8. Size carry-over (relative range)

| Pair | corr log RR [95% CI] | 2020–22 | 2023–26 | core hours | P(B RR ≥ 1) if A RR low third | mid third | high third | average day |
|---|---|---|---|---|---|---|---|---|
| Asia → London, same day | 0.39 [0.35, 0.43] | 0.38 | 0.40 | 0.35 | 36% | 48% | 66% | 50% |
| London → New York, same day | 0.25 [0.20, 0.29] | 0.26 | 0.24 | 0.20 | 45% | 47% | 60% | 50% |
| New York → next trading day's Asia | 0.37 [0.33, 0.41] | 0.38 | 0.36 | 0.27 | 34% | 49% | 63% | 49% |
| Asia → New York, same day | 0.24 [0.20, 0.29] | 0.25 | 0.24 | 0.21 | 46% | 47% | 58% | 50% |
| New York → next trading day's London | 0.29 [0.24, 0.33] | 0.25 | 0.32 | 0.23 | 42% | 48% | 59% | 50% |

Reading: when Asia's range is in its bottom third (RR < 0.83), London is bigger than its recent median 36% of the time; when Asia is in its top third (RR ≥ 1.20), 66%. This is the most dependable relationship here, and it is about volatility, not direction.

### 9. How confident, and does it hold over time?

**Is the state of B related to the state of A at all?** Chi-square test of independence (5 × 5 states). p (perm) shuffles the days; p (shift) shifts one series in time by ≥ 30 days, which keeps volatility clustering, so it is the stricter one. Cramér's V: 0 = unrelated, 0.1 ≈ weak.

| Pair | n | Cramér's V | p (perm) | p (shift) | p 2020–22 | p 2023–26 | p core hours |
|---|---|---|---|---|---|---|---|
| Asia → London, same day | 1714 | 0.081 | < 0.001 | 0.001 | 0.220 | 0.002 | 0.002 |
| London → New York, same day | 1658 | 0.048 | 0.510 | 0.511 | 0.701 | 0.658 | 0.666 |
| Asia → New York, same day | 1658 | 0.046 | 0.580 | 0.576 | 0.565 | 0.206 | 0.043 |
| New York → next trading day's Asia | 1657 | 0.080 | < 0.001 | 0.001 | < 0.001 | 0.248 | 0.036 |
| New York → next trading day's London | 1657 | 0.057 | 0.154 | 0.146 | 0.049 | 0.412 | 0.193 |
| (Asia, London) → NY, 5-state combos n ≥ 40 | 1294 | 0.068 | 0.980 | 0.978 | 0.205 | 0.989 | 0.113 |
| (Asia, London) → NY, 4-state combos n ≥ 40 | 1592 | 0.066 | 0.993 | 0.995 | 0.237 | 0.977 | 0.183 |

The descriptive "given NY" tables are the Asia → NY and London → NY tables read from the other side (lift is symmetric), so they have the same tests. Related at the 5% level (shift test): Asia → London, same day (V = 0.081; 2020–22 p = 0.220, 2023–26 p = 0.002), New York → next trading day's Asia (V = 0.080; 2020–22 p < 0.001, 2023–26 p = 0.248). Weak, and each is carried by one half of the data, which is why the individual cells below are judged on consistency rather than on the table test.

**Individual cells.** 18 of 180 predictive cells pass the consistency rule; by chance 5.3 would (median 5, 95th percentile 10, max 15 in 300 shifted runs; p = 0.003). A false-discovery-rate correction over all 330 reported cells keeps 1 at q < 0.05: Asia → London: Two-way → consolidation (8.4% vs 18.8%, q = 0.031). So read the consistent list as candidates: the ones that fit the size story are the believable ones. Table 3 lists them.

**Headline cells by period** (conditional / average day; per year: conditional / that year's average (n))

| Cell | n | All years | Lift | 2020–22 | 2023–26 | Core hours | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Asia → London, same day: Trend (either) → Trend (either) | 450 | 24.2% vs 23.6% | 1.03 | 25% / 22% | 24% / 25% | 22% / 25% | 20%/19% (59) | 27%/22% (64) | 27%/24% (60) | 17%/23% (70) | 31%/27% (78) | 24%/27% (67) | 23%/22% (52) |
| London → New York, same day: Trend (either) → Trend (either) | 400 | 26.2% vs 28.0% | 0.94 | 26% / 26% | 27% / 29% | 27% / 27% | 30%/25% (46) | 24%/27% (58) | 23%/26% (60) | 25%/32% (57) | 25%/28% (69) | 29%/29% (70) | 30%/30% (40) |
| New York → next trading day's Asia: Trend (either) → Trend (either) | 464 | 26.7% vs 26.2% | 1.02 | 25% / 25% | 28% / 27% | 25% / 26% | 23%/26% (57) | 26%/24% (69) | 25%/24% (65) | 30%/27% (79) | 30%/29% (69) | 22%/26% (72) | 30%/27% (53) |
| New York → next trading day's London: Trend (either) → Trend (either) | 464 | 25.2% vs 23.8% | 1.06 | 26% / 22% | 25% / 25% | 24% / 25% | 19%/20% (57) | 29%/22% (69) | 28%/24% (65) | 14%/22% (79) | 29%/28% (69) | 36%/27% (72) | 21%/22% (53) |
| New York → next trading day's Asia: Trend (either) → Consolidation | 464 | 13.4% vs 17.2% | 0.78 | 13% / 19% | 14% / 16% | 15% / 16% | 14%/22% (57) | 10%/15% (69) | 14%/20% (65) | 14%/16% (79) | 13%/15% (69) | 14%/15% (72) | 15%/19% (53) |
| New York → next trading day's Asia: Trend (either) → Two-way | 464 | 15.1% vs 11.0% | 1.37 | 16% / 11% | 14% / 11% | 14% / 11% | 16%/12% (57) | 19%/11% (69) | 14%/10% (65) | 13%/11% (79) | 20%/13% (69) | 14%/12% (72) | 9%/8% (53) |
| New York → next trading day's Asia: Trend down → Trend up | 216 | 21.8% vs 17.0% | 1.28 | 19% / 14% | 23% / 19% | 18% / 15% | 17%/14% (24) | 22%/16% (37) | 19%/13% (27) | 30%/22% (43) | 22%/20% (32) | 19%/17% (26) | 19%/16% (27) |
| New York → next trading day's Asia: Trend up → Trend up | 248 | 12.9% vs 17.0% | 0.76 | 8% / 14% | 17% / 19% | 13% / 15% | 6%/14% (33) | 6%/16% (32) | 11%/13% (38) | 11%/22% (36) | 24%/20% (37) | 9%/17% (46) | 27%/16% (26) |
| New York → next trading day's Asia: Consolidation → Consolidation | 307 | 24.1% vs 17.2% | 1.40 | 28% / 19% | 20% / 16% | 22% / 16% | 33%/22% (46) | 22%/15% (46) | 31%/20% (49) | 10%/16% (49) | 22%/15% (41) | 25%/15% (40) | 28%/19% (36) |
| New York → next trading day's London: Consolidation → Consolidation | 307 | 24.1% vs 18.8% | 1.28 | 23% / 20% | 25% / 18% | 24% / 18% | 22%/20% (46) | 24%/24% (46) | 24%/16% (49) | 20%/18% (49) | 17%/17% (41) | 25%/19% (40) | 39%/17% (36) |
| Asia → London, same day: Consolidation → Consolidation | 294 | 24.8% vs 18.8% | 1.32 | 26% / 20% | 24% / 18% | 26% / 18% | 26%/21% (54) | 35%/23% (37) | 20%/16% (50) | 29%/18% (42) | 28%/18% (40) | 14%/19% (37) | 24%/17% (34) |
| London → New York, same day: Consolidation → Consolidation | 294 | 22.1% vs 18.5% | 1.19 | 23% / 19% | 21% / 18% | 20% / 18% | 19%/20% (42) | 24%/18% (55) | 26%/20% (38) | 16%/20% (43) | 24%/16% (41) | 24%/16% (46) | 21%/20% (29) |
| Asia → London, same day: Two-way → Consolidation | 191 | 8.4% vs 18.8% | 0.45 | 14% / 20% | 4% / 18% | 16% / 18% | 7%/21% (30) | 25%/23% (28) | 11%/16% (28) | 4%/18% (28) | 6%/18% (32) | 3%/19% (31) | 0%/17% (14) |
| Asia → London, same day: Trend down → Trend up | 158 | 18.4% vs 13.5% | 1.36 | 16% / 11% | 20% / 15% | 10% / 14% | 15%/13% (26) | 14%/10% (21) | 18%/11% (28) | 19%/13% (16) | 24%/17% (25) | 23%/17% (22) | 15%/15% (20) |
| London on days New York was …: Consolidation → Consolidation | 307 | 21.2% vs 17.7% | 1.19 | 22% / 18% | 20% / 17% | 20% / 18% | 17%/18% (46) | 28%/22% (46) | 20%/15% (49) | 14%/17% (49) | 24%/16% (41) | 28%/18% (40) | 17%/16% (36) |
| Asia on days New York was …: Consolidation → Consolidation | 307 | 20.5% vs 17.2% | 1.19 | 26% / 19% | 16% / 16% | 19% / 16% | 28%/22% (46) | 24%/14% (46) | 27%/20% (49) | 10%/17% (49) | 12%/15% (41) | 15%/14% (40) | 28%/19% (36) |

### 10. Day of week

- **Monday Asia** (the Sunday-evening reopen) is different: it consolidates 11.1% (all Asia sessions 17.2%), is two-way 16.7% (11.1%) and trends down 13.7% (9.2%), plausibly because weekend news is traded at the reopen. That also shifts the "Friday NY → next Asia" rows.
- **Monday New York** is the quietest NY: consolidation 22.5%, two-way 6.8%. Thursday NY trends most (30.7%).
- The headline carry-over holds on every weekday, e.g. NY consolidation → next Asia consolidation: Mon 26% vs 20%, Tue 31% vs 23%, Wed 24% vs 14%, Thu 20% vs 18%, Fri→Mon 19% vs 11%. No weekday reverses a headline relationship; per-weekday cells are in `results.json` → `conditional_by_dow`.

| Session | Weekday | n | Trend (either) | Trend up | Trend down | Consolidation | Two-way | Mixed |
|---|---|---|---|---|---|---|---|---|
| Asia | Mon | 342 | 27.8% | 14.0% | 13.7% | 11.1% | 16.7% | 44.4% |
| Asia | Tue | 346 | 26.0% | 18.2% | 7.8% | 19.9% | 10.4% | 43.6% |
| Asia | Wed | 344 | 23.0% | 15.7% | 7.3% | 23.3% | 9.0% | 44.8% |
| Asia | Thu | 345 | 27.8% | 18.0% | 9.9% | 14.2% | 9.9% | 48.1% |
| Asia | Fri | 337 | 26.7% | 19.3% | 7.4% | 17.2% | 9.8% | 46.3% |
| Asia | **all** | 1714 | **26.3%** | **17.0%** | **9.2%** | **17.2%** | **11.1%** | **45.4%** |
| London | Mon | 342 | 24.0% | 14.0% | 9.9% | 17.3% | 10.2% | 48.5% |
| London | Tue | 346 | 20.5% | 10.7% | 9.8% | 19.1% | 13.3% | 47.1% |
| London | Wed | 344 | 20.9% | 11.0% | 9.9% | 20.3% | 13.4% | 45.3% |
| London | Thu | 345 | 28.1% | 17.1% | 11.0% | 17.7% | 11.9% | 42.3% |
| London | Fri | 337 | 24.3% | 14.8% | 9.5% | 19.6% | 12.2% | 43.9% |
| London | **all** | 1714 | **23.6%** | **13.5%** | **10.0%** | **18.8%** | **12.2%** | **45.4%** |
| New York | Mon | 311 | 25.1% | 12.9% | 12.2% | 22.5% | 6.8% | 45.7% |
| New York | Tue | 343 | 30.3% | 17.5% | 12.8% | 17.8% | 11.1% | 40.8% |
| New York | Wed | 342 | 27.2% | 13.2% | 14.0% | 17.3% | 12.9% | 42.7% |
| New York | Thu | 335 | 30.7% | 15.8% | 14.9% | 17.9% | 14.3% | 37.0% |
| New York | Fri | 327 | 26.3% | 15.3% | 11.0% | 17.4% | 12.2% | 44.0% |
| New York | **all** | 1658 | **28.0%** | **15.0%** | **13.0%** | **18.5%** | **11.5%** | **42.0%** |

### 11. Core-hours check (Asia 00:00–06:00, London 08:00–12:00, NY 13:30–17:30)

The conclusions do not change: states stay close to independent (London → NY p = 0.666; Asia → NY becomes borderline, p = 0.043, V = 0.064), size still carries over (correlations 0.35 / 0.20 / 0.27), and consolidation still follows consolidation (lifts 1.43 Asia → London, 1.31 NY → next Asia, 1.29 NY → next London). What does not survive are the two directional patterns tied to a handover (Asia down → London up; two-way London → NY against its late swing). The core windows leave gaps between sessions, so anything that only works across 06:00–08:00 or 12:00–13:30 disappears there.

## Tables

### Table 1. How often each state occurs

| Session | n | Trend (either) | Trend up | Trend down | Consolidation | Two-way | Mixed |
|---|---|---|---|---|---|---|---|
| Asia | 1714 | 26.3% | 17.0% | 9.2% | 17.2% | 11.1% | 45.4% |
| Asia (core hours) | 1713 | 26.3% | 15.0% | 11.3% | 16.4% | 11.5% | 45.8% |
| London | 1714 | 23.6% | 13.5% | 10.0% | 18.8% | 12.2% | 45.4% |
| London (core hours) | 1714 | 25.3% | 13.6% | 11.7% | 18.1% | 11.9% | 44.6% |
| New York | 1658 | 28.0% | 15.0% | 13.0% | 18.5% | 11.5% | 42.0% |
| New York (core hours) | 1658 | 27.0% | 14.7% | 12.3% | 18.2% | 11.0% | 43.8% |

By year:

| Session | Year | n | Trend (either) | Trend up | Trend down | Consolidation | Two-way | Mixed |
|---|---|---|---|---|---|---|---|---|
| Asia | 2020 | 239 | 24.7% | 13.8% | 10.9% | 22.6% | 12.6% | 40.2% |
| Asia | 2021 | 258 | 24.8% | 16.7% | 8.1% | 14.3% | 10.9% | 50.0% |
| Asia | 2022 | 258 | 23.3% | 12.4% | 10.9% | 19.4% | 10.9% | 46.5% |
| Asia | 2023 | 257 | 27.2% | 21.0% | 6.2% | 16.3% | 10.9% | 45.5% |
| Asia | 2024 | 259 | 30.1% | 20.5% | 9.7% | 15.4% | 12.4% | 42.1% |
| Asia | 2025 | 258 | 26.0% | 17.4% | 8.5% | 14.3% | 12.0% | 47.7% |
| Asia | 2026 | 185 | 28.1% | 17.3% | 10.8% | 18.4% | 7.6% | 45.9% |
| London | 2020 | 239 | 19.2% | 12.6% | 6.7% | 20.5% | 15.1% | 45.2% |
| London | 2021 | 258 | 22.5% | 10.1% | 12.4% | 22.9% | 11.2% | 43.4% |
| London | 2022 | 258 | 23.6% | 11.2% | 12.4% | 15.9% | 12.0% | 48.4% |
| London | 2023 | 257 | 22.6% | 12.8% | 9.7% | 17.9% | 10.9% | 48.6% |
| London | 2024 | 259 | 27.4% | 16.6% | 10.8% | 17.8% | 9.3% | 45.6% |
| London | 2025 | 258 | 27.1% | 17.1% | 10.1% | 19.4% | 13.2% | 40.3% |
| London | 2026 | 185 | 21.6% | 14.6% | 7.0% | 16.8% | 14.6% | 47.0% |
| New York | 2020 | 231 | 24.7% | 14.3% | 10.4% | 19.9% | 10.8% | 44.6% |
| New York | 2021 | 251 | 27.5% | 12.7% | 14.7% | 18.3% | 10.0% | 44.2% |
| New York | 2022 | 250 | 26.0% | 15.2% | 10.8% | 19.6% | 14.0% | 40.4% |
| New York | 2023 | 249 | 31.7% | 14.5% | 17.3% | 19.7% | 10.8% | 37.8% |
| New York | 2024 | 249 | 27.7% | 14.9% | 12.9% | 16.5% | 12.0% | 43.8% |
| New York | 2025 | 249 | 28.9% | 18.5% | 10.4% | 16.1% | 13.3% | 41.8% |
| New York | 2026 | 179 | 29.6% | 14.5% | 15.1% | 20.1% | 8.9% | 41.3% |

No state is below 8% of sessions overall (the rarest is Asia trend down at 9.2%), so the definitions were used unchanged. Below 8% in a single year: Asia trend down 2023 (6.2%), Asia two-way 2026 (7.6%), London trend down 2020 (6.7%), London trend down 2026 (7.0%). Mostly down-trends, which are rarer than up-trends in every session over this period (up vs down: Asia 17.0% vs 9.2%, London 13.5% vs 10.0%, New York 15.0% vs 13.0%). Use "trend (either way)" when a direction-specific cell is thin.

### Table 2. Conditional state tables

Rows: the state of the first session (n days). Cells: P(later session in that state) and, in brackets, the lift. **Bold** = passes the consistency rule. Last row: the average day. 95% intervals, halves and core-hours numbers for every cell are in `results.json` → `conditional` and `csv/conditional.csv`.

**Asia → London, same day (predictive)**

| First session was | n | Trend (either) | Trend up | Trend down | Consolidation | Two-way | Mixed |
|---|---|---|---|---|---|---|---|
| Trend up | 292 | 20.9% (0.89) | 12.7% (0.94) | 8.2% (0.82) | 17.5% (0.93) | 12.3% (1.01) | 49.3% (1.09) |
| Trend down | 158 | 30.4% (1.29) | 18.4% (1.36) | 12.0% (1.20) | **11.4% (0.61)** | **17.1% (1.40)** | 41.1% (0.91) |
| Consolidation | 294 | 22.1% (0.94) | 12.6% (0.93) | 9.5% (0.95) | **24.8% (1.32)** | **7.1% (0.59)** | 45.9% (1.01) |
| Two-way | 191 | 26.2% (1.11) | 14.7% (1.08) | 11.5% (1.15) | **8.4% (0.45)** | **17.3% (1.42)** | 48.2% (1.06) |
| Mixed | 779 | 23.1% (0.98) | 13.0% (0.96) | 10.1% (1.01) | 21.1% (1.12) | 11.8% (0.97) | 44.0% (0.97) |
| Trend (either) | 450 | 24.2% (1.03) | 14.7% (1.08) | 9.6% (0.95) | 15.3% (0.82) | 14.0% (1.15) | 46.4% (1.02) |
| Average day | 1714 | 23.6% | 13.5% | 10.0% | 18.8% | 12.2% | 45.4% |

**London → New York, same day (predictive)**

| First session was | n | Trend (either) | Trend up | Trend down | Consolidation | Two-way | Mixed |
|---|---|---|---|---|---|---|---|
| Trend up | 229 | 24.0% (0.86) | 14.0% (0.93) | 10.0% (0.77) | 20.1% (1.08) | 13.5% (1.18) | 42.4% (1.01) |
| Trend down | 171 | 29.2% (1.04) | 14.0% (0.94) | 15.2% (1.17) | **14.6% (0.79)** | 10.5% (0.91) | 45.6% (1.09) |
| Consolidation | 294 | 25.2% (0.90) | 14.6% (0.98) | 10.5% (0.81) | 22.1% (1.19) | 10.2% (0.89) | 42.5% (1.01) |
| Two-way | 201 | 31.3% (1.12) | 16.9% (1.13) | 14.4% (1.11) | **13.4% (0.73)** | 10.4% (0.91) | 44.8% (1.07) |
| Mixed | 763 | 29.1% (1.04) | 15.1% (1.01) | 14.0% (1.08) | 18.9% (1.02) | 11.9% (1.04) | 40.1% (0.96) |
| Trend (either) | 400 | 26.2% (0.94) | 14.0% (0.94) | 12.2% (0.94) | 17.8% (0.96) | 12.2% (1.06) | 43.8% (1.04) |
| Average day | 1658 | 28.0% | 15.0% | 13.0% | 18.5% | 11.5% | 42.0% |

**Asia → New York, same day (predictive; London in between)**

| First session was | n | Trend (either) | Trend up | Trend down | Consolidation | Two-way | Mixed |
|---|---|---|---|---|---|---|---|
| Trend up | 282 | 29.1% (1.04) | 17.7% (1.19) | 11.3% (0.87) | 16.3% (0.88) | 11.7% (1.02) | 42.9% (1.02) |
| Trend down | 153 | 28.1% (1.00) | **10.5% (0.70)** | 17.6% (1.35) | 17.6% (0.95) | 10.5% (0.91) | 43.8% (1.04) |
| Consolidation | 285 | 28.8% (1.03) | 14.7% (0.99) | 14.0% (1.08) | 22.1% (1.19) | **8.8% (0.76)** | 40.4% (0.96) |
| Two-way | 185 | 28.1% (1.00) | 14.6% (0.98) | 13.5% (1.04) | 15.7% (0.85) | 13.0% (1.13) | 43.2% (1.03) |
| Mixed | 753 | 27.2% (0.97) | 15.0% (1.00) | 12.2% (0.94) | 18.9% (1.02) | 12.4% (1.07) | 41.6% (0.99) |
| Trend (either) | 435 | 28.7% (1.03) | 15.2% (1.01) | 13.6% (1.04) | 16.8% (0.91) | 11.3% (0.98) | 43.2% (1.03) |
| Average day | 1658 | 28.0% | 15.0% | 13.0% | 18.5% | 11.5% | 42.0% |

**New York → next trading day's Asia (predictive)**

| First session was | n | Trend (either) | Trend up | Trend down | Consolidation | Two-way | Mixed |
|---|---|---|---|---|---|---|---|
| Trend up | 248 | 23.4% (0.89) | **12.9% (0.76)** | 10.5% (1.14) | 16.5% (0.96) | 13.7% (1.25) | 46.4% (1.02) |
| Trend down | 216 | 30.6% (1.17) | **21.8% (1.28)** | 8.8% (0.95) | **9.7% (0.57)** | 16.7% (1.52) | 43.1% (0.94) |
| Consolidation | 307 | 21.2% (0.81) | 14.7% (0.86) | **6.5% (0.71)** | **24.1% (1.40)** | 6.5% (0.59) | 48.2% (1.06) |
| Two-way | 191 | 26.7% (1.02) | 18.8% (1.11) | 7.9% (0.85) | 16.8% (0.97) | 11.5% (1.05) | 45.0% (0.99) |
| Mixed | 695 | 27.9% (1.07) | 17.4% (1.03) | 10.5% (1.14) | 16.8% (0.98) | 10.1% (0.92) | 45.2% (0.99) |
| Trend (either) | 464 | 26.7% (1.02) | 17.0% (1.00) | 9.7% (1.05) | 13.4% (0.78) | **15.1% (1.37)** | 44.8% (0.98) |
| Average day | 1657 | 26.2% | 17.0% | 9.2% | 17.2% | 11.0% | 45.6% |

**New York → next trading day's London (predictive)**

| First session was | n | Trend (either) | Trend up | Trend down | Consolidation | Two-way | Mixed |
|---|---|---|---|---|---|---|---|
| Trend up | 248 | 24.2% (1.02) | 16.1% (1.17) | 8.1% (0.80) | 18.5% (0.99) | 14.9% (1.25) | 42.3% (0.93) |
| Trend down | 216 | 26.4% (1.11) | 15.3% (1.11) | 11.1% (1.11) | **13.4% (0.72)** | 13.4% (1.13) | 46.8% (1.03) |
| Consolidation | 307 | 22.1% (0.93) | 10.4% (0.76) | 11.7% (1.17) | **24.1% (1.28)** | 9.1% (0.77) | 44.6% (0.98) |
| Two-way | 191 | 24.1% (1.01) | 13.6% (0.99) | 10.5% (1.05) | 15.7% (0.84) | 9.9% (0.84) | 50.3% (1.10) |
| Mixed | 695 | 23.5% (0.99) | 14.0% (1.01) | 9.5% (0.95) | 19.0% (1.01) | 12.1% (1.02) | 45.5% (1.00) |
| Trend (either) | 464 | 25.2% (1.06) | 15.7% (1.14) | 9.5% (0.95) | 16.2% (0.86) | 14.2% (1.20) | 44.4% (0.97) |
| Average day | 1657 | 23.8% | 13.8% | 10.0% | 18.8% | 11.9% | 45.6% |

**Asia on days New York was … (same day, descriptive: Asia happened first)**

| First session was | n | Trend (either) | Trend up | Trend down | Consolidation | Two-way | Mixed |
|---|---|---|---|---|---|---|---|
| Trend up | 248 | 26.6% (1.01) | 20.2% (1.19) | **6.5% (0.70)** | 16.9% (0.99) | 10.9% (0.98) | 45.6% (1.00) |
| Trend down | 216 | 27.3% (1.04) | 14.8% (0.87) | 12.5% (1.35) | 18.5% (1.08) | 11.6% (1.04) | 42.6% (0.94) |
| Consolidation | 307 | 23.8% (0.91) | 15.0% (0.88) | 8.8% (0.95) | 20.5% (1.19) | 9.4% (0.85) | 46.3% (1.02) |
| Two-way | 191 | 25.7% (0.98) | 17.3% (1.02) | 8.4% (0.91) | **13.1% (0.76)** | 12.6% (1.13) | 48.7% (1.07) |
| Mixed | 696 | 27.0% (1.03) | 17.4% (1.02) | 9.6% (1.04) | 16.5% (0.96) | 11.5% (1.03) | 45.0% (0.99) |
| Trend (either) | 464 | 26.9% (1.03) | 17.7% (1.04) | 9.3% (1.00) | 17.7% (1.03) | 11.2% (1.00) | 44.2% (0.97) |
| Average day | 1658 | 26.2% | 17.0% | 9.2% | 17.2% | 11.2% | 45.4% |

**London on days New York was … (same day, descriptive: London happened first)**

| First session was | n | Trend (either) | Trend up | Trend down | Consolidation | Two-way | Mixed |
|---|---|---|---|---|---|---|---|
| Trend up | 248 | 22.6% (0.94) | 12.9% (0.93) | 9.7% (0.94) | 17.3% (0.98) | 13.7% (1.13) | 46.4% (1.01) |
| Trend down | 216 | 22.7% (0.94) | 10.6% (0.77) | 12.0% (1.17) | 14.4% (0.81) | 13.4% (1.11) | 49.5% (1.08) |
| Consolidation | 307 | 23.1% (0.96) | 15.0% (1.08) | **8.1% (0.79)** | 21.2% (1.19) | **8.8% (0.73)** | 46.9% (1.02) |
| Two-way | 191 | 25.7% (1.06) | 16.2% (1.18) | 9.4% (0.91) | 15.7% (0.89) | 11.0% (0.91) | 47.6% (1.04) |
| Mixed | 696 | 25.1% (1.04) | 13.9% (1.01) | 11.2% (1.09) | 18.0% (1.01) | 12.9% (1.07) | 44.0% (0.96) |
| Trend (either) | 464 | 22.6% (0.94) | 11.9% (0.86) | 10.8% (1.04) | 15.9% (0.90) | 13.6% (1.12) | 47.8% (1.04) |
| Average day | 1658 | 24.1% | 13.8% | 10.3% | 17.7% | 12.1% | 46.0% |

### Table 3. Cells that pass the consistency rule

| Pair | Kind | First session | Later session | n | p vs average | Lift | Lift 2020–22 | Lift 2023–26 | Lift core | z | q (BH) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Asia → London, same day | predictive | Two-way | Consolidation | 191 | 8.4% vs 18.8% | 0.45 | 0.71 | 0.21 | 0.87 | -3.91 | 0.03 |
| New York → next trading day's Asia | predictive | Consolidation | Consolidation | 307 | 24.1% vs 17.2% | 1.40 | 1.50 | 1.29 | 1.31 | 3.55 | 0.06 |
| New York → next trading day's Asia | predictive | Trend (either) | Two-way | 464 | 15.1% vs 11.0% | 1.37 | 1.50 | 1.28 | 1.25 | 3.33 | 0.10 |
| New York → next trading day's Asia | predictive | Trend down | Consolidation | 216 | 9.7% vs 17.2% | 0.57 | 0.24 | 0.84 | 0.78 | -3.12 | 0.15 |
| Asia → London, same day | predictive | Consolidation | Consolidation | 294 | 24.8% vs 18.8% | 1.32 | 1.33 | 1.30 | 1.43 | 2.91 | 0.20 |
| Asia → London, same day | predictive | Consolidation | Two-way | 294 | 7.1% vs 12.2% | 0.59 | 0.61 | 0.55 | 0.57 | -2.91 | 0.20 |
| New York → next trading day's London | predictive | Consolidation | Consolidation | 307 | 24.1% vs 18.8% | 1.28 | 1.17 | 1.38 | 1.29 | 2.65 | 0.29 |
| Asia → London, same day | predictive | Trend down | Consolidation | 158 | 11.4% vs 18.8% | 0.61 | 0.74 | 0.47 | 0.88 | -2.50 | 0.38 |
| Asia → London, same day | predictive | Two-way | Two-way | 191 | 17.3% vs 12.2% | 1.42 | 1.28 | 1.54 | 1.36 | 2.28 | 0.63 |
| New York → next trading day's London | predictive | Trend down | Consolidation | 216 | 13.4% vs 18.8% | 0.72 | 0.57 | 0.83 | 0.84 | -2.16 | 0.64 |
| New York → next trading day's Asia | predictive | Trend down | Trend up | 216 | 21.8% vs 17.0% | 1.28 | 1.33 | 1.24 | 1.21 | 2.02 | 0.76 |
| London → New York, same day | predictive | Two-way | Consolidation | 201 | 13.4% vs 18.5% | 0.73 | 0.71 | 0.74 | 0.88 | -1.98 | 0.76 |
| Asia → London, same day | predictive | Trend down | Two-way | 158 | 17.1% vs 12.2% | 1.40 | 1.26 | 1.53 | 1.39 | 1.97 | 0.76 |
| New York → next trading day's Asia | predictive | Trend up | Trend up | 248 | 12.9% vs 17.0% | 0.76 | 0.54 | 0.87 | 0.84 | -1.85 | 0.80 |
| New York → next trading day's Asia | predictive | Consolidation | Trend down | 307 | 6.5% vs 9.2% | 0.71 | 0.69 | 0.71 | 0.80 | -1.82 | 0.80 |
| Asia → New York, same day | predictive | Trend down | Trend up | 153 | 10.5% vs 15.0% | 0.70 | 0.89 | 0.55 | 0.86 | -1.64 | 0.83 |
| Asia → New York, same day | predictive | Consolidation | Two-way | 285 | 8.8% vs 11.5% | 0.76 | 0.88 | 0.65 | 0.76 | -1.60 | 0.83 |
| London → New York, same day | predictive | Trend down | Consolidation | 171 | 14.6% vs 18.5% | 0.79 | 0.78 | 0.80 | 0.89 | -1.39 | 0.84 |
| London on days New York was … | descriptive | Consolidation | Two-way | 307 | 8.8% vs 12.1% | 0.73 | 0.71 | 0.74 | 0.88 | -1.98 | 0.76 |
| Asia on days New York was … | descriptive | Trend up | Trend down | 248 | 6.5% vs 9.2% | 0.70 | 0.89 | 0.55 | 0.86 | -1.64 | 0.83 |
| Asia on days New York was … | descriptive | Two-way | Consolidation | 191 | 13.1% vs 17.2% | 0.76 | 0.88 | 0.65 | 0.76 | -1.60 | 0.83 |
| London on days New York was … | descriptive | Consolidation | Trend down | 307 | 8.1% vs 10.3% | 0.79 | 0.78 | 0.80 | 0.89 | -1.39 | 0.84 |

Descriptive rows repeat predictive cells from the other side (same lift). z = adjusted residual of the cell; q = Benjamini–Hochberg adjusted p over every cell reported.

### Table 4. Direction: continuation vs reversal

| Pair | Both trended (n) | Same direction [95% CI] | Expected | 2020–22 | 2023–26 | Core hours | B trends with A (given A trended) | B trends against A (given A trended) | Two-way B pushed A's way first, then reversed |
|---|---|---|---|---|---|---|---|---|---|
| Asia → London, same day | 109 | 51.4% [42%, 61%] | 50.9% | 51.1% (n 45) | 51.6% (n 64) | 54.6% (n 97) | 12.4% vs 12.3% | 11.8% vs 11.3% | 65.1% vs 51.1% (n 63) |
| London → New York, same day | 105 | 55.2% [46%, 64%] | 50.2% | 61.9% (n 42) | 50.8% (n 63) | 50.4% (n 117) | 14.5% vs 14.1% | 11.8% vs 13.9% | 42.9% vs 52.2% (n 49) |
| Asia → New York, same day | 125 | 61.6% [53%, 70%] | 51.1% | 54.3% (n 46) | 65.8% (n 79) | 61.8% (n 131) | 17.7% vs 14.3% | 11.0% vs 13.7% | 46.9% vs 52.8% (n 49) |
| New York → next trading day's Asia | 124 | 41.1% [33%, 50%] | 49.0% | 36.2% (n 47) | 44.2% (n 77) | 42.7% (n 110) | 11.0% vs 13.4% | 15.7% vs 12.8% | 48.6% vs 49.7% (n 70) |
| New York → next trading day's London | 117 | 54.7% [46%, 63%] | 50.2% | 63.3% (n 49) | 48.5% (n 68) | 51.9% (n 108) | 13.8% vs 12.0% | 11.4% vs 11.8% | 48.5% vs 50.9% (n 66) |

"Expected" allows for the fact that up-trends are more common than down-trends. By direction (up/down) and for two-way first sessions (late-swing measures), see `results.json` → `direction`.

London trended; did NY trend the same way, by what Asia did?

| Asia | London trend days | NY trends with London | NY trends against London |
|---|---|---|---|
| Asia trended the same way | 56 | 21.4% vs 14.3% | 5.4% vs 13.7% |
| Asia trended the other way | 52 | 11.5% vs 14.1% | 13.5% vs 13.9% |
| Asia did not trend | 292 | 13.7% vs 14.1% | 12.7% vs 13.9% |
| Asia consolidated | 65 | 13.8% vs 14.1% | 12.3% vs 13.9% |
| Asia was two-way | 50 | 20.0% vs 14.1% | 8.0% vs 13.9% |
| Any Asia | 400 | 14.5% vs 14.1% | 11.8% vs 13.9% |

When Asia and London trended the same way, NY trended their way 21.4% vs 14.3% and against them only 5.4% vs 13.7% (n = 56; core hours 22.6% vs 13.6%). When they trended opposite ways, NY trended with London 11.5% vs 14.1% and against it 13.5% vs 13.9% (n = 52; core hours, against London 26.2% vs 13.6%). A few dozen days each: hints, not findings.

### Table 5. Levels (see section 7)

### Table 6. (Asia, London) → New York, combinations with n ≥ 40

| Asia | London | n | NY trend (either) | NY trend up | NY trend down | NY consolidation | NY two-way | NY mixed |
|---|---|---|---|---|---|---|---|---|
| Mixed | Mixed | 338 | 28.4% (1.01) | 14.8% (0.99) | 13.6% (1.04) | 20.1% (1.09) | 13.9% (1.21) | 37.6% (0.90) |
| Trend (either) | Mixed | 203 | 29.6% (1.06) | 15.8% (1.05) | 13.8% (1.06) | 13.8% (0.74) | 10.8% (0.94) | 45.8% (1.09) |
| Mixed | Trend (either) | 177 | 26.0% (0.93) | 14.1% (0.94) | 11.9% (0.91) | 16.9% (0.92) | 11.9% (1.03) | 45.2% (1.08) |
| Mixed | Consolidation | 147 | 25.9% (0.92) | 15.6% (1.05) | 10.2% (0.78) | 21.1% (1.14) | 10.2% (0.89) | 42.9% (1.02) |
| Consolidation | Mixed | 133 | 31.6% (1.13) | 15.8% (1.06) | 15.8% (1.21) | 24.1% (1.30) | 9.0% (0.78) | 35.3% (0.84) |
| Trend (either) | Trend (either) | 108 | 25.9% (0.93) | 11.1% (0.74) | 14.8% (1.14) | 20.4% (1.10) | 13.0% (1.13) | 40.7% (0.97) |
| Mixed | Two-way | 91 | 27.5% (0.98) | 16.5% (1.10) | 11.0% (0.84) | 14.3% (0.77) | 11.0% (0.95) | 47.3% (1.13) |
| Two-way | Mixed | 89 | 27.0% (0.96) | 13.5% (0.90) | 13.5% (1.03) | 18.0% (0.97) | 11.2% (0.98) | 43.8% (1.04) |
| Consolidation | Consolidation | 67 | 28.4% (1.01) | 16.4% (1.10) | 11.9% (0.92) | 23.9% (1.29) | 6.0% (0.52) | 41.8% (1.00) |
| Trend (either) | Consolidation | 66 | 24.2% (0.87) | 13.6% (0.91) | 10.6% (0.81) | 22.7% (1.23) | 12.1% (1.05) | 40.9% (0.97) |
| Consolidation | Trend (either) | 65 | 26.2% (0.93) | 15.4% (1.03) | 10.8% (0.83) | 16.9% (0.91) | 12.3% (1.07) | 44.6% (1.06) |
| Trend (either) | Two-way | 58 | 36.2% (1.29) | 22.4% (1.50) | 13.8% (1.06) | 13.8% (0.74) | 8.6% (0.75) | 41.4% (0.99) |
| Two-way | Trend (either) | 50 | 28.0% (1.00) | 18.0% (1.20) | 10.0% (0.77) | 16.0% (0.86) | 12.0% (1.04) | 44.0% (1.05) |
| Average day |  | 1658 | 28.0% | 15.0% | 13.0% | 18.5% | 11.5% | 42.0% |

Trend up and down merged so that more combinations reach n = 40; the 5-state version is in `results.json` → `combined` (grid "5state").

## Definitions and method

- **Data**: engine.load_m1(): Dukascopy XAU/USD BID 1m bars, backtester/public/data/GOLD_DUKA. Trading days 2020-01-02 → 2026-09-18; partial final session 2026-09-21 dropped. 119 days fall in the US/UK clock-change weeks.
- **Sessions** are cut from each trading day's own 1m bars by London clock time. In clock-change weeks Asia is 9 hours (22:00–07:00) and NY 8 hours (13:00–21:00), which nudges RR by roughly ±6% on those days; US data at 08:30 New York then lands at 12:30 London, inside the London session.
- **Usable sessions**: at least 85% of the expected 1m bars. This removes 56 US-holiday early-close New York sessions (they would read as "consolidation" only because they are cut short); the same days are removed from NY in the core-hours variant. The RR baseline uses the previous 20 usable sessions, so the first 20 days of the data have no state.
- **Pairs**: same-day pairs use the same trading day; "next" pairs pair NY with the following trading day (Friday → Monday, and across holidays). Year, half and weekday are those of the first session's day.
- **Statistics**: 95% Wilson intervals; chi-square test of independence with p-values from 10,000 label permutations and from circular time shifts (≥ 30 days); cell z = adjusted residual; q = Benjamini–Hochberg; consistency rule and its chance calibration as described in section 9; level "geo" expectations from quantile bins of the distance between the later session's open and the earlier session's levels.
- **Consistency rule** (the lead's criteria, with the 1.1 / 0.9 thresholds for the halves and the core-hours variant set before looking at any conditional result): n_condition >= 100 and lift >= 1.2 (or <= 0.8) on the full sample, and lift >= 1.1 (or <= 0.9) in 2020-22, in 2023-26 and in the core-hours variant. I had also planned to require an FDR q < 0.05; only one cell meets that, so q is reported alongside instead of used as a filter, and the chance calibration in section 9 measures how many consistent cells luck alone produces.

## Files

- `results.json`: every table, machine-readable; its `README` key documents each section and field.
- `sessions.csv`: one row per trading day with each session's open/high/low/close, range, ER, RR, state, bar count, time of high/low (London), plus the core-hours variant (`core_` columns). Join on `sess_ny` (the engine's day number) or `date`. An empty state means the session is unusable (`*_note` = short / warmup).
- `csv/*.csv`: the same tables as `results.json`, one file each.
- Scripts: `build.py` (runs everything: `python gold_sessions/build.py` from `backtester/research`), `sessions_data.py` (session table), `analysis.py` (all statistics), `stats_utils.py` (Wilson, chi-square, permutation / shift tests, BH), `report.py` (this file), `verify.py` (independent checks: OHLC recomputed from the raw CSVs, RR, states, every cell re-counted; all pass).
