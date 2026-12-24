"""
Drill down into S3 LowBreakLong — test filters to remove losers and improve WR.
Base strategy: break below yest low → above EMA → bearish candle above EMA → long.
Wide stop at day's low.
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
data['jst'] = data['time'] + timedelta(hours=9)
data['jst_min'] = data['jst'].dt.hour * 60 + data['jst'].dt.minute
data['jst_date'] = data['jst'].dt.date
data['sd'] = data['jst_date'].astype(object)
data.loc[data['jst'].dt.hour < 7, 'sd'] = data['jst_date'] - timedelta(days=1)

daily = data.groupby('sd').agg(open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')).reset_index()
daily['bullish'] = daily['close'] > daily['open']
daily['range_pts'] = daily['high'] - daily['low']
daily['range_pct'] = daily['range_pts'] / daily['open'] * 100

def compute_ema(values, n=10):
    k = 2 / (n + 1)
    ema = np.zeros(len(values))
    ema[0] = values[0]
    for i in range(1, len(values)):
        ema[i] = values[i] * k + ema[i-1] * (1 - k)
    return ema

session_data = {}
for sd_id, grp in data.groupby('sd', sort=False):
    grp = grp.sort_values('jst_min')
    grp3 = grp.set_index('time').resample('3min').agg(
        open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')
    ).dropna()
    if len(grp3) < 15: continue
    opens = grp3['open'].values.astype(float)
    highs = grp3['high'].values.astype(float)
    lows = grp3['low'].values.astype(float)
    closes = grp3['close'].values.astype(float)
    ema10 = compute_ema(closes, 10)
    times = grp3.index.values
    jst_t = pd.to_datetime(times) + timedelta(hours=9)
    jst_hours = jst_t.hour + jst_t.minute / 60
    session_data[sd_id] = (opens, highs, lows, closes, ema10, jst_hours, times)

print(f'Loaded {len(session_data)} sessions ({__import__("time").time()-t0:.1f}s)', flush=True)

# ─── COLLECT ALL RAW S3 TRADES WITH METADATA ───────────────────────
trades = []
for si, sd_id in enumerate(session_data):
    sd_idx = daily['sd'].tolist().index(sd_id)
    if sd_idx == 0: continue
    today = daily.iloc[sd_idx]; yest = daily.iloc[sd_idx - 1]
    if not (yest['low'] < today['open'] < yest['high']): continue
    
    opens, highs, lows, closes, ema10, jst_hours, times = session_data[sd_id]
    n = len(closes)
    
    breakdown = above_ema = False
    trigger = entry_level = stop_price = None
    sess_low = float('inf')
    breakdown_depth = 0.0
    breakdown_idx = -1
    ema_cross_idx = -1
    
    for i in range(n):
        sess_low = min(sess_low, lows[i])
        if not breakdown:
            if lows[i] < yest['low']:
                breakdown = True
                breakdown_idx = i
                breakdown_depth = (yest['low'] - lows[i]) / yest['low'] * 100
            else:
                continue
        
        if not above_ema:
            if closes[i] > ema10[i]:
                above_ema = True
                ema_cross_idx = i
            else:
                continue
        
        if closes[i] < opens[i] and closes[i] > ema10[i]:
            trigger = i
            entry_level = highs[i]
            stop_price = sess_low
            
            # --- metadata for filtering ---
            bars_to_recovery = i - breakdown_idx  # bars from breakdown to EMA cross
            ema_slope = (ema10[i] - ema10[max(0,i-3)]) / ema10[max(0,i-3)] * 100 if i >= 3 else 0
            breakdown_to_entry_pct = (entry_level - sess_low) / sess_low * 100
            # Entry hour
            entry_hour = jst_hours[trigger]
            break
    
    if trigger is None: continue
    entry_fill = entry_level
    R = entry_fill - stop_price
    if R <= 0: continue
    
    entry_bar = None
    for j in range(trigger + 1, n):
        if highs[j] >= entry_fill: entry_bar = j; break
    if entry_bar is None: continue
    
    max_r = 0.0
    stopped = False
    for k in range(entry_bar, n):
        peak_r = (highs[k] - entry_fill) / R
        max_r = max(max_r, peak_r)
        if lows[k] <= stop_price:
            stopped = True
            break
    if not stopped:
        pnl_close = (closes[-1] - entry_fill) / R
        max_r = max(max_r, pnl_close)
    
    trades.append({
        'entry_hour': entry_hour, 'max_r': max_r, 'stopped': stopped,
        'breakdown_depth': breakdown_depth,
        'bars_to_recovery': bars_to_recovery,
        'ema_slope': ema_slope,
        'breakdown_to_entry_pct': breakdown_to_entry_pct,
        'yest_range_pct': float(yest['range_pct']),
        'today_open': float(today['open']),
        'yest_high': float(yest['high']),
        'yest_low': float(yest['low']),
    })

df = pd.DataFrame(trades)
print(f'S3 trades: {len(df)}', flush=True)

# ─── TEST FILTERS ───────────────────────────────────────────────────
def simulate(df, target_r=3.0):
    """Simulate PnL with given target, accounting for stop."""
    max_r = df['max_r'].values
    stopped = df['stopped'].values.astype(bool)
    close_pnl = np.where(max_r >= target_r, target_r, max_r)
    pnls = np.where(stopped & (max_r < target_r), -1.0, close_pnl)
    return pnls

filters = []

# 1. By entry hour
for hr_start, hr_end, label in [(7,18,'All hours'), (9,12,'H9-12'), (10,12,'H10-12'), (10,11,'H10-11'), (11,12,'H11-12')]:
    sub = df[(df['entry_hour'] >= hr_start) & (df['entry_hour'] < hr_end)]
    if len(sub) >= 20:
        pnls = simulate(sub, 3.0)
        pnls_5 = simulate(sub, 5.0)
        filters.append({
            'filter': f'Time {label}',
            'trades': len(sub),
            'wr_3R': (pnls > 0).sum() / len(pnls) * 100,
            'avg_3R': pnls.mean(),
            'tot_3R': pnls.sum(),
            'wr_5R': (pnls_5 > 0).sum() / len(pnls_5) * 100,
            'avg_5R': pnls_5.mean(),
            'tot_5R': pnls_5.sum(),
        })

# 2. By breakdown depth (% below yesterday's low)
for lo, hi, label in [(0.05, 999, 'Depth>0.05%'), (0.1, 999, 'Depth>0.1%'), (0.2, 999, 'Depth>0.2%'), (0.3, 999, 'Depth>0.3%'), (0, 0.5, 'Depth<0.5%'), (0, 0.3, 'Depth<0.3%'), (0, 0.2, 'Depth<0.2%'), (0, 0.1, 'Depth<0.1%')]:
    if lo == 0:
        sub = df[df['breakdown_depth'] < hi]
    elif hi == 999:
        sub = df[df['breakdown_depth'] >= lo]
    else:
        sub = df[(df['breakdown_depth'] >= lo) & (df['breakdown_depth'] < hi)]
    if len(sub) >= 20:
        pnls = simulate(sub, 3.0)
        filters.append({
            'filter': f'Depth {">" if lo > 0 else "<"}{lo if lo > 0 else hi}%',
            'trades': len(sub),
            'wr_3R': (pnls > 0).sum() / len(pnls) * 100,
            'avg_3R': pnls.mean(),
            'tot_3R': pnls.sum(),
            'wr_5R': (simulate(sub, 5.0) > 0).sum() / len(sub) * 100,
            'avg_5R': simulate(sub, 5.0).mean(),
            'tot_5R': simulate(sub, 5.0).sum(),
        })

# 3. By EMA slope at trigger
for lo in [-999, 0.0, 0.01, 0.02, 0.05]:
    if lo == -999:
        sub = df
        label = 'Any slope'
    else:
        sub = df[df['ema_slope'] >= lo]
        label = f'EMA slope>={lo:.2f}%'
    if len(sub) >= 20:
        pnls = simulate(sub, 3.0)
        filters.append({
            'filter': label,
            'trades': len(sub),
            'wr_3R': (pnls > 0).sum() / len(pnls) * 100,
            'avg_3R': pnls.mean(),
            'tot_3R': pnls.sum(),
            'wr_5R': (simulate(sub, 5.0) > 0).sum() / len(sub) * 100,
            'avg_5R': simulate(sub, 5.0).mean(),
            'tot_5R': simulate(sub, 5.0).sum(),
        })

# 4. By bars to recovery (how quickly price recovered after breakdown)
for lo, hi, label in [(0, 20, '<20 bars'), (0, 10, '<10 bars'), (0, 5, '<5 bars'), (10, 999, '>10 bars'), (5, 20, '5-20 bars'), (20, 999, '>20 bars')]:
    if lo == 0 and hi == 999: continue
    if lo == 0:
        sub = df[df['bars_to_recovery'] < hi]
    elif hi == 999:
        sub = df[df['bars_to_recovery'] >= lo]
    else:
        sub = df[(df['bars_to_recovery'] >= lo) & (df['bars_to_recovery'] < hi)]
    if len(sub) >= 20:
        pnls = simulate(sub, 3.0)
        filters.append({
            'filter': f'Recov {label}',
            'trades': len(sub),
            'wr_3R': (pnls > 0).sum() / len(pnls) * 100,
            'avg_3R': pnls.mean(),
            'tot_3R': pnls.sum(),
            'wr_5R': (simulate(sub, 5.0) > 0).sum() / len(sub) * 100,
            'avg_5R': simulate(sub, 5.0).mean(),
            'tot_5R': simulate(sub, 5.0).sum(),
        })

# 5. By yesterday's range
for lo in [0, 0.5, 1.0, 1.5]:
    if lo == 0:
        sub = df
        label = 'Any range'
    else:
        sub = df[df['yest_range_pct'] >= lo]
        label = f'Yest range>={lo:.1f}%'
    if len(sub) >= 20:
        pnls = simulate(sub, 3.0)
        filters.append({
            'filter': label,
            'trades': len(sub),
            'wr_3R': (pnls > 0).sum() / len(pnls) * 100,
            'avg_3R': pnls.mean(),
            'tot_3R': pnls.sum(),
            'wr_5R': (simulate(sub, 5.0) > 0).sum() / len(sub) * 100,
            'avg_5R': simulate(sub, 5.0).mean(),
            'tot_5R': simulate(sub, 5.0).sum(),
        })
    sub_low = df[df['yest_range_pct'] < lo] if lo > 0 else None
    if sub_low is not None and len(sub_low) >= 20:
        pnls = simulate(sub_low, 3.0)
        filters.append({
            'filter': f'Yest range<{lo:.1f}%',
            'trades': len(sub_low),
            'wr_3R': (pnls > 0).sum() / len(pnls) * 100,
            'avg_3R': pnls.mean(),
            'tot_3R': pnls.sum(),
            'wr_5R': (simulate(sub_low, 5.0) > 0).sum() / len(sub_low) * 100,
            'avg_5R': simulate(sub_low, 5.0).mean(),
            'tot_5R': simulate(sub_low, 5.0).sum(),
        })

# 6. BREAKDOWN DEPTH + TIME COMBO
for hr_start, hr_end, hr_label in [(9,13,'H9-13'), (10,12,'H10-12')]:
    for depth_lo in [0, 0.1]:
        if depth_lo == 0:
            sub = df[(df['entry_hour'] >= hr_start) & (df['entry_hour'] < hr_end)]
            label = f'{hr_label} only'
        else:
            sub = df[(df['entry_hour'] >= hr_start) & (df['entry_hour'] < hr_end) & (df['breakdown_depth'] >= depth_lo)]
            label = f'{hr_label} + depth>{depth_lo}%'
        if len(sub) >= 20:
            pnls = simulate(sub, 3.0)
            filters.append({
                'filter': label,
                'trades': len(sub),
                'wr_3R': (pnls > 0).sum() / len(pnls) * 100,
                'avg_3R': pnls.mean(),
                'tot_3R': pnls.sum(),
                'wr_5R': (simulate(sub, 5.0) > 0).sum() / len(sub) * 100,
                'avg_5R': simulate(sub, 5.0).mean(),
                'tot_5R': simulate(sub, 5.0).sum(),
            })

# ─── REPORT ─────────────────────────────────────────────────────────
print(f'\n{"="*130}')
print(f'S3 FILTER SCREENING — sorted by 3R total PnL (min 20 trades)')
print(f'{"="*130}')
print(f'{"Filter":>40s} {"Trades":>6s} {"WR3R":>6s} {"Avg3R":>7s} {"Tot3R":>8s}  {"WR5R":>6s} {"Avg5R":>7s} {"Tot5R":>8s}')
print(f'{"-"*40} {"-"*6} {"-"*6} {"-"*7} {"-"*8}  {"-"*6} {"-"*7} {"-"*8}')

filters.sort(key=lambda x: x['tot_3R'], reverse=True)
for f in filters:
    print(f'{f["filter"]:>40s} {f["trades"]:>6d} {f["wr_3R"]:>5.1f}% {f["avg_3R"]:>+6.3f}R {f["tot_3R"]:>+8.1f}R  '
          f'{f["wr_5R"]:>5.1f}% {f["avg_5R"]:>+6.3f}R {f["tot_5R"]:>+8.1f}R')

# Best combo by WR
print(f'\n{"="*130}')
print(f'SORTED BY WR (3R target)')
print(f'{"="*130}')
filters.sort(key=lambda x: x['wr_3R'], reverse=True)
print(f'{"Filter":>40s} {"Trades":>6s} {"WR3R":>6s} {"Avg3R":>7s} {"Tot3R":>8s}  {"WR5R":>6s} {"Avg5R":>7s} {"Tot5R":>8s}')
print(f'{"-"*40} {"-"*6} {"-"*6} {"-"*7} {"-"*8}  {"-"*6} {"-"*7} {"-"*8}')
for f in filters[:15]:
    print(f'{f["filter"]:>40s} {f["trades"]:>6d} {f["wr_3R"]:>5.1f}% {f["avg_3R"]:>+6.3f}R {f["tot_3R"]:>+8.1f}R  '
          f'{f["wr_5R"]:>5.1f}% {f["avg_5R"]:>+6.3f}R {f["tot_5R"]:>+8.1f}R')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
