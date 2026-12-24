"""
S3 — combine best single filters to push WR higher.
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
            ema_slope = (ema10[i] - ema10[max(0,i-3)]) / ema10[max(0,i-3)] * 100 if i >= 3 else 0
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
        'ema_slope': ema_slope,
        'yest_range_pct': float(yest['range_pct']),
    })

df = pd.DataFrame(trades)
print(f'S3 trades: {len(df)}', flush=True)

# ─── FILTER COMBOS ──────────────────────────────────────────────────
def simulate(df, target_r=3.0):
    max_r = df['max_r'].values
    stopped = df['stopped'].values.astype(bool)
    close_pnl = np.where(max_r >= target_r, target_r, max_r)
    pnls = np.where(stopped & (max_r < target_r), -1.0, close_pnl)
    return pnls

combos = [
    ('Depth>0.1%', df['breakdown_depth'] > 0.1),
    ('Depth>0.05%', df['breakdown_depth'] > 0.05),
    ('EMA>=0.05%', df['ema_slope'] >= 0.05),
    ('EMA>=0.02%', df['ema_slope'] >= 0.02),
    ('H9-13', (df['entry_hour'] >= 9) & (df['entry_hour'] < 13)),
    ('H9-12', (df['entry_hour'] >= 9) & (df['entry_hour'] < 12)),
    ('Range<1.5%', df['yest_range_pct'] < 1.5),
]

results = []
for name, mask in combos:
    sub = df[mask]
    if len(sub) < 20: continue
    for target in [2.0, 3.0, 4.0, 5.0]:
        pnls = simulate(sub, target)
        wr = (pnls > 0).sum() / len(pnls) * 100
        results.append({
            'filter': name, 'trades': len(sub), 'target': f'{target:.0f}R',
            'wr': wr, 'avg': pnls.mean(), 'tot': pnls.sum(),
        })

# Single filters table
print(f'\n{"="*120}')
print(f'SINGLE FILTERS — all targets')
print(f'{"="*120}')
for target in ['2R','3R','4R','5R']:
    print(f'\n--- Target: {target} ---')
    sub = [r for r in results if r['target'] == target]
    sub.sort(key=lambda x: x['tot'], reverse=True)
    print(f'{"Filter":>25s} {"Trades":>6s} {"WR":>6s} {"Avg":>7s} {"Total":>8s}')
    print(f'{"-"*25} {"-"*6} {"-"*6} {"-"*7} {"-"*8}')
    for r in sub[:10]:
        print(f'{r["filter"]:>25s} {r["trades"]:>6d} {r["wr"]:>5.1f}% {r["avg"]:>+6.3f}R {r["tot"]:>+8.1f}R')

# ─── 2-FILTER COMBOS ───────────────────────────────────────────────
print(f'\n{"="*120}')
print(f'2-FILTER COMBOS — target 3R (min 20 trades)')
print(f'{"="*120}')
combo_results = []
for (n1, m1), (n2, m2) in [(combos[i], combos[j]) for i in range(len(combos)) for j in range(i+1, len(combos))]:
    sub = df[m1 & m2]
    if len(sub) < 20: continue
    for target in [3.0]:
        pnls = simulate(sub, target)
        wr = (pnls > 0).sum() / len(pnls) * 100
        combo_results.append({
            'filter': f'{n1} + {n2}', 'trades': len(sub),
            'wr': wr, 'avg': pnls.mean(), 'tot': pnls.sum(),
        })

combo_results.sort(key=lambda x: x['tot'], reverse=True)
print(f'{"Filter":>40s} {"Trades":>6s} {"WR":>6s} {"Avg":>7s} {"Total":>8s}')
print(f'{"-"*40} {"-"*6} {"-"*6} {"-"*7} {"-"*8}')
for r in combo_results:
    print(f'{r["filter"]:>40s} {r["trades"]:>6d} {r["wr"]:>5.1f}% {r["avg"]:>+6.3f}R {r["tot"]:>+8.1f}R')

# ─── 3-FILTER COMBOS ───────────────────────────────────────────────
print(f'\n{"="*120}')
print(f'3-FILTER COMBOS — target 3R (min 15 trades)')
print(f'{"="*120}')
best_combos = ['Depth>0.05%', 'Depth>0.1%', 'EMA>=0.02%', 'EMA>=0.05%', 'H9-13', 'H9-12', 'Range<1.5%']
from itertools import combinations
combo3_results = []
for c3 in combinations(best_combos, 3):
    mask = pd.Series(True, index=df.index)
    label_parts = []
    for c in c3:
        for name, m in combos:
            if name == c:
                mask &= m
                label_parts.append(name)
                break
    sub = df[mask]
    if len(sub) < 15: continue
    pnls = simulate(sub, 3.0)
    combo3_results.append({
        'filter': ' + '.join(label_parts), 'trades': len(sub),
        'wr': (pnls > 0).sum() / len(pnls) * 100,
        'avg': pnls.mean(), 'tot': pnls.sum(),
    })

combo3_results.sort(key=lambda x: x['tot'], reverse=True)
print(f'{"Filter":>55s} {"Trades":>6s} {"WR":>6s} {"Avg":>7s} {"Total":>8s}')
print(f'{"-"*55} {"-"*6} {"-"*6} {"-"*7} {"-"*8}')
for r in combo3_results:
    print(f'{r["filter"]:>55s} {r["trades"]:>6d} {r["wr"]:>5.1f}% {r["avg"]:>+6.3f}R {r["tot"]:>+8.1f}R')

# ─── BEST COMBO YEAR-BY-YEAR ──────────────────────────────────────
print(f'\n{"="*120}')
print(f'TOP COMBOS YEAR-BY-YEAR')
print(f'{"="*120}')

combos_to_check = [
    ('Depth>0.05% + EMA>=0.02% + H9-12', (df['breakdown_depth'] > 0.05) & (df['ema_slope'] >= 0.02) & (df['entry_hour'] >= 9) & (df['entry_hour'] < 12)),
    ('Depth>0.05% + EMA>=0.02% + H9-13', (df['breakdown_depth'] > 0.05) & (df['ema_slope'] >= 0.02) & (df['entry_hour'] >= 9) & (df['entry_hour'] < 13)),
    ('EMA>=0.05% + H9-13', (df['ema_slope'] >= 0.05) & (df['entry_hour'] >= 9) & (df['entry_hour'] < 13)),
    ('Depth>0.1% + Range<1.5%', (df['breakdown_depth'] > 0.1) & (df['yest_range_pct'] < 1.5)),
]

for label, mask in combos_to_check:
    combo = df[mask].copy()
    print(f'\n--- {label} ({len(combo)} trades) ---')
    for target in [2.0, 3.0, 5.0]:
        pnls = simulate(combo, target)
        wr = (pnls > 0).sum() / len(pnls) * 100
        print(f'  Target {target:>3.0f}R: WR={wr:>5.1f}%  Avg={pnls.mean():>+7.3f}R  Total={pnls.sum():>+8.1f}R')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
