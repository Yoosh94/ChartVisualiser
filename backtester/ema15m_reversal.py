"""
15min EMA-reversal strategy:
LONG: Price crosses above 10EMA → first bearish candle closing above EMA → long above candle high, stop below candle low.
SHORT: Price crosses below 10EMA → first bullish candle closing below EMA → short below candle low, stop above candle high.

Find best take-profit via R distribution.
"""
import pandas as pd, numpy as np, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
t0 = __import__('time').time()

dfs = []
for y in range(2020, 2027):
    p = DATA / f'{y}.csv'
    if p.exists():
        df = pd.read_csv(p, parse_dates=['Date'])
        df.columns = ['time','open','high','low','close','volume']
        df['time'] = pd.to_datetime(df['time'], utc=True)
        dfs.append(df)
data = pd.concat(dfs, ignore_index=True).sort_values('time').reset_index(drop=True)

print(f'Loaded {len(data)} rows ({__import__("time").time()-t0:.1f}s)', flush=True)

# Resample to 15min
ohlc = data.set_index('time').resample('15min').agg(
    open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')
).dropna()

opens = ohlc['open'].values.astype(float)
highs = ohlc['high'].values.astype(float)
lows = ohlc['low'].values.astype(float)
closes = ohlc['close'].values.astype(float)
times = ohlc.index.values
n = len(closes)

# 10-period EMA
k = 2 / (10 + 1)
ema10 = np.zeros(n)
ema10[0] = closes[0]
for i in range(1, n):
    ema10[i] = closes[i] * k + ema10[i-1] * (1 - k)

print(f'Resampled to {n} bars ({__import__("time").time()-t0:.1f}s)', flush=True)

# ─── FIND TRADES ───────────────────────────────────────────────────
trades = []

# We need to detect EMA crosses
# State: -1 = below EMA, 1 = above EMA
state = -1 if closes[0] <= ema10[0] else 1

for i in range(1, n):
    # Check for EMA cross
    if closes[i-1] <= ema10[i-1] and closes[i] > ema10[i]:
        # Bullish cross: price moves above EMA
        state = 1
        # Now look for first bearish candle still above EMA
        for j in range(i, n):
            if closes[j] < ema10[j]:
                # Price dropped back below EMA — no valid setup
                state = -1
                break
            # Bearish candle (close < open) still above EMA
            if closes[j] < opens[j] and closes[j] > ema10[j]:
                # Trigger found — entry above candle high, stop below candle low
                entry_price = highs[j]
                stop_price = lows[j]
                R = entry_price - stop_price
                if R <= 0: 
                    state = 1  # still above EMA
                    continue
                
                # Find entry bar (when price breaks above candle high)
                entry_bar = None
                for k in range(j + 1, n):
                    if highs[k] >= entry_price:
                        entry_bar = k
                        break
                
                if entry_bar is not None:
                    max_r = 0.0
                    stopped = False
                    stop_hit = False
                    for k in range(entry_bar, n):
                        peak_r = (highs[k] - entry_price) / R
                        max_r = max(max_r, peak_r)
                        if lows[k] <= stop_price:
                            stop_hit = True
                            break
                    
                    if stop_hit:
                        pnl_r = -1.0
                    else:
                        pnl_r = (closes[-1] - entry_price) / R
                        # also update max_r for close
                        max_r = max(max_r, pnl_r)
                    
                    trades.append({
                        'direction': 'LONG',
                        'entry_bar': entry_bar,
                        'exit_bar': k if stop_hit else n-1,
                        'entry_price': entry_price,
                        'stop_price': stop_price,
                        'R': R,
                        'max_r': max_r,
                        'pnl_r': pnl_r,
                        'stopped': stop_hit,
                    })
                
                state = 1  # still above EMA after trigger
                break  # found trigger, continue scanning
            # Otherwise wait for bearish candle
            continue
            # If we exhaust bars without finding bearish candle, no trade
            state = 1
    
    elif closes[i-1] >= ema10[i-1] and closes[i] < ema10[i]:
        # Bearish cross: price moves below EMA
        state = -1
        # Now look for first bullish candle still below EMA
        for j in range(i, n):
            if closes[j] > ema10[j]:
                state = 1
                break
            # Bullish candle (close > open) still below EMA
            if closes[j] > opens[j] and closes[j] < ema10[j]:
                # Trigger found — short below candle low, stop above candle high
                entry_price = lows[j]
                stop_price = highs[j]
                R = stop_price - entry_price
                if R <= 0:
                    state = -1
                    continue
                
                # Find entry bar (when price breaks below candle low)
                entry_bar = None
                for k in range(j + 1, n):
                    if lows[k] <= entry_price:
                        entry_bar = k
                        break
                
                if entry_bar is not None:
                    max_r = 0.0
                    stop_hit = False
                    for k in range(entry_bar, n):
                        peak_r = (entry_price - lows[k]) / R
                        max_r = max(max_r, peak_r)
                        if highs[k] >= stop_price:
                            stop_hit = True
                            break
                    
                    if stop_hit:
                        pnl_r = -1.0
                    else:
                        pnl_r = (entry_price - closes[-1]) / R
                        max_r = max(max_r, pnl_r)
                    
                    trades.append({
                        'direction': 'SHORT',
                        'entry_bar': entry_bar,
                        'exit_bar': k if stop_hit else n-1,
                        'entry_price': entry_price,
                        'stop_price': stop_price,
                        'R': R,
                        'max_r': max_r,
                        'pnl_r': pnl_r,
                        'stopped': stop_hit,
                    })
                
                state = -1
                break
            # Otherwise wait for bullish candle
            continue

df = pd.DataFrame(trades)
print(f'Total trades: {len(df)}', flush=True)

def simulate(df, target_r):
    """Simulate with a target (take profit)."""
    pnls = np.where(df['max_r'].values >= target_r, target_r, df['pnl_r'].values)
    return pnls

# Separated by direction
for direction in ['LONG', 'SHORT', 'ALL']:
    if direction == 'ALL':
        sub = df
    else:
        sub = df[df['direction'] == direction]
    if len(sub) < 5: continue
    
    print(f'\n{"="*100}')
    print(f'{direction} — {len(sub)} trades')
    print(f'{"="*100}')
    print(f'  Stop type: candle low/high  |  Avg R-multiple (candle): {sub["R"].mean():.1f} pts')
    
    # Base PnL (no target, hold to stop or session end)
    base_pnl = sub['pnl_r']
    wr = (base_pnl > 0).sum() / len(sub) * 100
    print(f'  Hold to stop/end: WR={wr:.1f}%  Avg={base_pnl.mean():+.3f}R  Total={base_pnl.sum():+.1f}R')
    
    # R distribution
    print(f'\n  R distribution (peak R reached):')
    for r_target in [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0]:
        hit = (sub['max_r'].abs() >= r_target).sum()
        pct = hit / len(sub) * 100
        print(f'    >= {r_target:>3.1f}R: {pct:>5.1f}% trades')
    
    # Test different targets
    print(f'\n  Take-profit targets:')
    print(f'  {"Target":>6s} {"WR":>6s} {"AvgR":>7s} {"TotalR":>8s} {"WinR":>7s} {"LossR":>7s}')
    for target in [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0]:
        pnls = simulate(sub, target)
        wr = (pnls > 0).sum() / len(pnls) * 100
        wins = pnls[pnls > 0]
        losses = pnls[pnls <= 0]
        avg_win = wins.mean() if len(wins) > 0 else 0
        avg_loss = losses.mean() if len(losses) > 0 else 0
        print(f'  {target:>5.1f}R: {wr:>5.1f}% {pnls.mean():>+7.3f}R {pnls.sum():>+8.1f}R {avg_win:>+7.3f}R {avg_loss:>+7.3f}R')
    
    # Year by year
    print(f'\n  Year-by-year (no target):')
    yr_arr = pd.to_datetime([str(t)[:10] for t in times[sub['entry_bar'].values]]).year
    sub = sub.copy()
    sub['year'] = yr_arr
    for yr, grp in sub.groupby('year'):
        wr = (grp['pnl_r'] > 0).sum() / len(grp) * 100
        print(f'  {int(yr):>5d}: {len(grp):>4d} trades, WR={wr:>5.1f}%, Avg={grp["pnl_r"].mean():>+7.3f}R, Total={grp["pnl_r"].sum():>+8.1f}R')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
