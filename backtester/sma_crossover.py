"""
100/200 SMA crossover system — always in the market.
Long when SMA100 > SMA200, short when SMA100 < SMA200.
Entry at close of crossover bar, exit at next crossover.
No stop loss. Risk unit = 1% of entry price (1R = entry * 0.01).
Test on 1min, 2min, 3min, 5min, 15min.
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

timeframes = [
    ('1min', '1min'),
    ('2min', '2min'),
    ('3min', '3min'),
    ('5min', '5min'),
    ('15min', '15min'),
]

all_results = []

for tf_label, tf in timeframes:
    t1 = __import__('time').time()
    
    # Resample all data to this timeframe
    ohlc = data.set_index('time').resample(tf).agg(
        open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')
    ).dropna()
    
    closes = ohlc['close'].values.astype(float)
    highs = ohlc['high'].values.astype(float)
    lows = ohlc['low'].values.astype(float)
    times = ohlc.index.values
    n = len(closes)
    
    if n < 210:  # need at least 200 bars for SMA200
        print(f'{tf_label}: only {n} bars, skipping')
        continue
    
    # Compute SMAs
    def sma(values, n):
        s = np.zeros(len(values))
        cum = np.cumsum(values)
        s[:n] = cum[:n] / np.arange(1, n+1)
        s[n:] = (cum[n:] - cum[:-n]) / n
        return s
    
    sma100 = sma(closes, 100)
    sma200 = sma(closes, 200)
    
    # Find crossovers
    # Position: 1 = long, -1 = short, 0 = flat (start)
    position = 0
    trades = []
    entry_price = 0
    entry_idx = 0
    entry_side = 0  # 1 for long, -1 for short
    
    prev_diff = sma100[199] - sma200[199]  # first valid bar where both SMAs exist
    
    for i in range(200, n):
        curr_diff = sma100[i] - sma200[i]
        
        # Check for crossover
        crossover = False
        side = 0
        
        if prev_diff <= 0 and curr_diff > 0:
            # Bullish crossover: SMA100 crosses above SMA200
            crossover = True
            side = 1  # long
        elif prev_diff >= 0 and curr_diff < 0:
            # Bearish crossover: SMA100 crosses below SMA200
            crossover = True
            side = -1  # short
        
        if crossover:
            exit_price = closes[i]
            
            if position != 0:
                # Close existing trade
                pnl_pct = (exit_price - entry_price) / entry_price * side  # positive for correct direction
                bars_held = i - entry_idx
                
                # Risk unit = 1% of entry price
                risk_unit = entry_price * 0.01
                r_multiple = (exit_price - entry_price) / risk_unit * side
                
                trades.append({
                    'entry_time': times[entry_idx],
                    'exit_time': times[i],
                    'side': 'LONG' if entry_side == 1 else 'SHORT',
                    'entry_price': entry_price,
                    'exit_price': exit_price,
                    'pnl_pct': pnl_pct,
                    'r_multiple': r_multiple,
                    'bars_held': bars_held,
                })
            
            # Enter new position at close
            position = side
            entry_side = side
            entry_price = exit_price
            entry_idx = i
        
        prev_diff = curr_diff
    
    df_trades = pd.DataFrame(trades)
    elapsed = __import__('time').time() - t1
    
    if len(df_trades) == 0:
        print(f'{tf_label}: no trades (elapsed {elapsed:.0f}s)')
        continue
    
    # Calculate statistics
    total_pnl_pct = df_trades['pnl_pct'].sum() * 100  # in %
    total_r = df_trades['r_multiple'].sum()
    
    # Separate long and short
    longs = df_trades[df_trades['side'] == 'LONG']
    shorts = df_trades[df_trades['side'] == 'SHORT']
    
    # Win rate
    def calc_stats(sub):
        if len(sub) == 0: return {}
        wins = sub[sub['r_multiple'] > 0]
        return {
            'n': len(sub),
            'wr': len(wins) / len(sub) * 100,
            'avg_r': sub['r_multiple'].mean(),
            'tot_r': sub['r_multiple'].sum(),
            'avg_hold': sub['bars_held'].mean(),
        }
    
    all_stats = calc_stats(df_trades)
    long_stats = calc_stats(longs)
    short_stats = calc_stats(shorts)
    
    # Distribution of R-multiples
    print(f'\n{"="*110}')
    print(f'{tf_label} — {len(df_trades)} trades ({elapsed:.0f}s)')
    print(f'{"="*110}')
    print(f'{"":>12s} {"Trades":>6s} {"WR":>6s} {"AvgR":>7s} {"TotalR":>8s} {"AvgHold":>8s}')
    print(f'{"All":>12s} {all_stats["n"]:>6d} {all_stats["wr"]:>5.1f}% {all_stats["avg_r"]:>+7.2f}R {all_stats["tot_r"]:>+8.1f}R {all_stats["avg_hold"]:>7.0f}bars')
    if long_stats: print(f'{"Long":>12s} {long_stats["n"]:>6d} {long_stats["wr"]:>5.1f}% {long_stats["avg_r"]:>+7.2f}R {long_stats["tot_r"]:>+8.1f}R {long_stats["avg_hold"]:>7.0f}bars')
    if short_stats: print(f'{"Short":>12s} {short_stats["n"]:>6d} {short_stats["wr"]:>5.1f}% {short_stats["avg_r"]:>+7.2f}R {short_stats["tot_r"]:>+8.1f}R {short_stats["avg_hold"]:>7.0f}bars')
    
    # R distribution
    print(f'\n  R distribution:')
    for r_target in [1, 2, 3, 4, 5, 10]:
        hit = (df_trades['r_multiple'].abs() >= r_target).sum()
        pct = hit / len(df_trades) * 100
        wins_at = (df_trades['r_multiple'] >= r_target).sum()
        print(f'    >= {r_target:>2d}R: {pct:>5.1f}% trades ({wins_at:>4d} long-winners)')
    
    # Year by year
    df_trades['year'] = [str(t)[:4] for t in df_trades['entry_time']]
    print(f'\n  Year-by-year:')
    print(f'  {"Year":>5s} {"Trades":>6s} {"WR":>6s} {"AvgR":>7s} {"TotalR":>8s}')
    for yr, grp in df_trades.groupby('year'):
        wr = (grp['r_multiple'] > 0).sum() / len(grp) * 100
        print(f'  {yr:>5s} {len(grp):>6d} {wr:>5.1f}% {grp["r_multiple"].mean():>+7.2f}R {grp["r_multiple"].sum():>+8.1f}R')
    
    all_results.append({
        'tf': tf_label,
        'trades': len(df_trades),
        'wr': all_stats['wr'],
        'avg_r': all_stats['avg_r'],
        'tot_r': all_stats['tot_r'],
        'avg_hold': all_stats['avg_hold'],
        'long_wr': long_stats.get('wr', 0),
        'short_wr': short_stats.get('wr', 0),
        'long_tot_r': long_stats.get('tot_r', 0),
        'short_tot_r': short_stats.get('tot_r', 0),
        'trades_per_year': len(df_trades) / 6,  # ~6 years
    })

# ─── FINAL COMPARISON ─────────────────────────────────────────────
print(f'\n{"="*110}')
print(f'FINAL COMPARISON — 100/200 SMA Crossover (1R = 1% of entry)')
print(f'{"="*110}')
print(f'{"TF":>6s} {"Trades":>6s} {"/yr":>5s} {"WR":>5s} {"AvgR":>6s} {"TotalR":>7s} {"Hold":>6s} {"LongWR":>6s} {"ShortWR":>6s}')
print(f'{"-"*6} {"-"*6} {"-"*5} {"-"*5} {"-"*6} {"-"*7} {"-"*6} {"-"*6} {"-"*6}')
for r in all_results:
    print(f'{r["tf"]:>6s} {r["trades"]:>6d} {r["trades_per_year"]:>4.0f} {r["wr"]:>4.1f}% {r["avg_r"]:>+5.1f}R {r["tot_r"]:>+7.1f}R '
          f'{r["avg_hold"]:>5.0f} {r["long_wr"]:>5.1f}% {r["short_wr"]:>5.1f}%')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
