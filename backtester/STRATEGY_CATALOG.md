# JP225 Strategy Catalog

All strategies use **break above/below Asia high/low** (07:00-09:00 JST range) as entry trigger.
Session = 07:00→06:59 JST next day. 1-min DUKASCOPY data Jan 2020–Jul 2026.

## SHORT STRATEGIES

### S1 — Break Asia Low + EMA Filter + Time Exit (original)
| Parameter | Value |
|---|---|
| Entry | Break below Asia low (07:00-09:00) after 09:00 |
| Filter | First 5 post-09:00 15m candles ALL below EMA10 |
| Stop | 1% above entry |
| Exit | Session close (06:00 JST next day) |
| **Trades** | 461 |
| **WR** | 59.2% |
| **Avg** | +0.371R |
| **Total** | **+171.2R** |
| Every year | Yes |

### S2 — Same + 09:30 candle bearish filter
| Parameter | Value |
|---|---|
| Same as S1 but also require 09:00-09:30 candle bearish | |
| **Trades** | 420 |
| **WR** | 62.4% |
| **Avg** | +0.400R |
| **Total** | **+168.0R** |
| Every year | Yes |

### S3 — Break Asia Low + EMA Filter + 3% Stop + Time Exit
| Parameter | Value |
|---|---|
| Entry | Break below Asia low after 09:00 |
| Filter | ema5_5of5 (same as S1) |
| Stop | 3% above entry |
| Exit | Session close |
| **Trades** | 461 |
| **WR** | 61.2% |
| **Avg** | +0.370R |
| **Total** | +170.6R |

---

## LONG STRATEGIES (Entry: Break Above Asia High)

### L1 — Profit 1% / Stop 3% (61% WR)
| Parameter | Value |
|---|---|
| Entry | Break above Asia high after 09:00 |
| Stop | 3% below entry |
| Exit | +1% profit target, else session close |
| **Trades** | 1,339 |
| **WR** | 61.0% |
| **Avg** | +0.130R |
| **Total** | **+174.7R** |
| Every year | Yes |
| R:R (win/loss) | **0.90:1** |
| Breakdown | 482 hit +1% target (+1.008%), 34 hit stop (-3%), 823 session close (-0.254%) |

### L2 — Hold to Session Close / Stop 3%
| Parameter | Value |
|---|---|
| Entry | Break above Asia high after 09:00 |
| Stop | 3% below entry |
| Exit | Session close (06:00 JST next day) |
| **Trades** | 1,339 |
| **WR** | 56.8% |
| **Avg** | +0.162R |
| **Total** | **+216.3R** |
| Every year | Yes |

### L3 — 2R Target / Stop 3% (best total return)
| Parameter | Value |
|---|---|
| Entry | Break above Asia high after 09:00 |
| Stop | 3% below entry |
| Exit | Target at 2× stop distance (+6%), else session close |
| **Trades** | 1,339 |
| **WR** | 56.8% |
| **Avg** | +0.168R |
| **Total** | **+224.8R** |
| Every year | Yes |
| R:R (win/loss) | **1.11:1** |
| Breakdown | 5 hit +6% target, 43 hit stop, 1291 session close (+0.249% avg) |

### L4 — Profit 0.5% / Stop 1% (highest WR)
| Parameter | Value |
|---|---|
| Entry | Break above Asia high after 09:00 |
| Stop | 1% below entry |
| Exit | +0.5% profit target, else session close |
| **Trades** | 1,339 |
| **WR** | 67.7% |
| **Avg** | +0.086R |
| **Total** | +115.7R |
| R:R (win/loss) | **0.65:1** |

### L5 — Profit 1% / Stop 1% (1:1 R:R)
| Parameter | Value |
|---|---|
| Entry | Break above Asia high after 09:00 |
| Stop | 1% below entry |
| Exit | +1% profit target, else session close |
| **Trades** | 1,339 |
| **WR** | 56.1% |
| **Avg** | +0.106R |
| **Total** | +142.6R |
| R:R (win/loss) | **1.05:1** |

### L6 — Trail 2% / Stop 3% (best R:R)
| Parameter | Value |
|---|---|
| Entry | Break above Asia high after 09:00 |
| Stop | 3% below entry |
| Exit | Trail 2% from high, else session close |
| **Trades** | 1,339 |
| **WR** | 54.9% |
| **Avg** | +0.140R |
| **Total** | +187.9R |
| R:R (win/loss) | **1.15:1** |

### L7 — Profit 3% / Stop 3% (aspirational)
| Parameter | Value |
|---|---|
| Entry | Break above Asia high after 09:00 |
| Stop | 3% below entry |
| Exit | +3% profit target, else session close |
| **Trades** | 1,339 |
| **WR** | 57.1% |
| **Avg** | +0.159R |
| **Total** | +212.6R |
| R:R (win/loss) | — |

### L8 — Release 03:00 JST / Stop 3%
| Parameter | Value |
|---|---|
| Entry | Break above Asia high after 09:00 |
| Stop | 3% below entry |
| Exit | 03:00 JST next day |
| **Trades** | 1,339 |
| **WR** | 58.0% |
| **Avg** | +0.108R |
| **Total** | +144.3R |

---

## ASIA-US PREDICTION

| Metric | Value |
|---|---|
| Asia-US return correlation | -0.004 (useless for direction) |
| Asia range < 50th pctile → US big move | 34.3% |
| Asia range > 90th pctile → US big move | **53.3%** |
| Wide Asia range signals volatility, not direction |

---

## FILES

| File | Contents |
|---|---|
| `public/JP225_Strategy_Results.xlsx` | Short + Long trade books, PnL charts |
| `public/Bullish_Final.xlsx` | All 84 bullish combos, year-by-year |
| `public/jp225_stop_tests.csv` | Short filter/stop matrix |
| `public/jp225_gap_15to9_strategy.csv` | Overnight gap analysis |
| `public/bullish_optimization_v2.csv` | Full bullish matrix |
