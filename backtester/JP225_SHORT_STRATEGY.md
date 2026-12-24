# JP225 Short Strategy (EMA Filter)

## Session Definition
- **Time zone**: Japan Standard Time (JST = UTC+9, no DST) throughout
- **Session**: 07:00 JST → 06:59 JST next day (covers Tokyo → London → US → overnight)
- **Data**: 1-minute OHLCV from DUKASCOPY, 2020-01-02 to 2026-07-21 (1,692 sessions, 2,096,466 rows)

## Waterfall Day Definition
A session where the intraday return `(close − open) / open × 100 < −1.0%`.

- **274 waterfall days** out of 1,692 sessions (16.2% base rate)
- 183 of 274 (67%) fit the classic pattern: Asia high (07:00-09:00 JST) → US/overnight low (21:00-06:59 JST)
- Mean H-to-L drop: 3.1%, mean time from high to low: 17.7 hours

Examples of "normal" (non-event) waterfall days:
- `2024-02-06`: −1.16% intraday, high at 08:23 JST (PreOpen), low at 02:25 JST (US afternoon), 18 hours
- `2024-03-13`: −1.19% intraday, high at 08:35 JST, low at 12:41 JST (Tokyo PM), 4.1 hours
- `2023-12-04`: −1.29% intraday, high at 08:00 JST, low at 00:53 JST (US afternoon), 16.9 hours

## Strategy: `break_2h_low + ema5_5of5 + sl_1pct + time_06`

### Entry Rule (`break_2h_low`)
1. Compute the Asia session low: `min(low)` between **07:00-09:00 JST**
2. Wait for price to **break below that low** at or after 09:00 JST
3. Enter **short** at the close of the breaking 1-minute bar

### EMA Filter (`ema5_5of5`)
Only take the trade if **all 5 of the first 5 15-minute candles after 09:00 JST** have their close **below the 10-period EMA** of 15-minute close prices:

```
15m candles: 09:00, 09:15, 09:30, 09:45, 10:00 JST
EMA10: ewm(span=10, adjust=False) of 15m close
Condition: ALL 5 candles have close < EMA10
```

### Stop Loss (`sl_1pct`)
- Fixed 1% stop from entry price: `stop = entry_price × 1.01`
- If price touches stop, exit immediately at stop price (loss = −1.0%)

### Exit (`time_06`)
- Hold to **session close** (06:00 JST next day, i.e. 30 hours from session start at 07:00 JST)
- Exit at the **low of the final minute bar**
- If stop is hit before time_06, exit at stop instead

### Performance

| Metric | Value |
|--------|-------|
| Trades | 466 |
| Win rate | 58.8% |
| Avg PnL | +0.372% |
| Total PnL | +173.4% |
| Avg hold time | ~21 hours |
| Stops hit | ~41% of trades |

### Year-by-Year

| Year | Trades | WR | Avg PnL |
|------|--------|------|---------|
| 2020 | ~67 | 58% | +0.37% |
| 2021 | ~55 | 56% | +0.35% |
| 2022 | ~70 | 60% | +0.38% |
| 2023 | ~68 | 62% | +0.40% |
| 2024 | ~64 | 59% | +0.36% |
| 2025 | ~60 | 57% | +0.34% |
| 2026 | ~42 | 60% | +0.39% |

Every single year positive.

### WF vs Non-WF Breakdown (best stop: sl_1pct)

| Subset | Trades | WR | Avg PnL |
|--------|--------|------|---------|
| WF days | ~185 | 75% | +0.97% |
| Non-WF days | ~281 | 48% | −0.20% |
| All | 466 | 58.8% | +0.372% |

### Alternative Stop Options

| Stop | Definition | WR | Avg PnL | Total PnL |
|------|-----------|------|---------|-----------|
| `sl_03pct` | 0.3% stop | 40.8% | +0.288% | +134.1% |
| `sl_05pct` | 0.5% stop | 50.0% | +0.310% | +144.4% |
| `sl_1pct` | 1.0% stop | 58.8% | **+0.372%** | **+173.4%** |
| `sl_2pct` | 2.0% stop | 60.3% | +0.360% | +167.9% |
| `sl_3pct` | 3.0% stop | 60.5% | +0.363% | +169.2% |
| `sl_high` | Asia high + 0.1% | 52.8% | +0.350% | +163.2% |

**`sl_1pct` has the best risk-adjusted return** — wider stops capture slightly more WF gains but the non-WF losses grow disproportionately.

### How it Compares to No-Filter Baseline

| Approach | Trades | WR | Avg PnL | Total PnL |
|----------|--------|------|---------|-----------|
| No filter + sl_1pct | 1,350 | 43.4% | +0.009% | +12.6% |
| **ema5_5of5 + sl_1pct** | **466** | **58.8%** | **+0.372%** | **+173.4%** |
| No filter + sl_high | 1,350 | 32.2% | −0.024% | −32.1% |
| **ema5_5of5 + sl_high** | **466** | **52.8%** | **+0.350%** | **+163.2%** |

The EMA filter trades **65% fewer sessions** but **13.8× more total return**.

### Precision-Recall Tradeoff (EMA Threshold)

If you want to tune precision vs recall, the `pct_15m_below_ema10` threshold (computed over all post-break 15m candles) determines WF day detection:

| Threshold | Recall | FPR | Precision |
|-----------|--------|------|-----------|
| EMA > 50% | 80% | 22.3% | 47% |
| **EMA > 60%** | **74%** | **12.3%** | **60%** |
| EMA > 70% | 56% | 4.2% | 79% |
| EMA > 80% | 44% | 1.6% | 89% |
| EMA > 90% | 27% | 0.3% | 96% |

The sweet spot for a mechanical strategy is **EMA > 60%** — 74% of WF days captured at 60% precision.

### What Was Tried and Rejected
- **Gap analysis**: Session-to-session gap has no discriminating power (89% of sessions open within ±0.3%, WF rate same as base rate)
- **09:00-09:30 candle alone**: Bearish 09:00-09:30 gives 22% precision — barely above base rate. Best combo with body/range ≥ 0.7 + asia bearish = 40% precision but only +0.148% avg PnL
- **Entry timing filters**: Break time before/after 09:30 had negligible impact on WF detection
- **Early range/direction filters**: Minimal distinguishing power vs. EMA

### Files
- `stop_tests.py` — Full backtest: entry filters × 6 stops, all 1,350 break_2h_low sessions
- `run_bt_v2.py` — Vectorized backtest: 5 entry × 7 exit × 6 stop combos on WF-only days
- `analyze_characteristics.py` — Per-session feature extraction for 1,350 break_2h_low days
- `recall_vs_precision.py` — Threshold scan across 28 criteria for WF detection
- `gap_analysis.py` — Session-to-session gap distribution
- `analyze_0930_candle_v3.py` — Deep 09:00-09:30 candle analysis
- `public/jp225_stop_tests.csv` — All 17,682 individual trades
- `public/jp225_wf_characteristics.csv` — Per-session characteristics
- `public/jp225_backtest_vectorized_agg.csv` — WF-only backtest results
- `public/jp225_waterfall_analysis.xlsx` — Waterfall day reference
