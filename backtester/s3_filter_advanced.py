"""
S3 — advanced filters: trigger candle size, EMA touches, session behavior, gap size.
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

# ─── COLLECT S3 TRADES WITH ADVANCED METADATA ──────────────────────
trades = []
for si, sd_id in enumerate(session_data):
    sd_idx = daily['sd'].tolist().index(sd_id)
    if sd_idx == 0: continue
    today = daily.iloc[sd_idx]; yest = daily.iloc[sd_idx - 1]
    if not (yest['low'] < today['open'] < yest['high']): continue
    
    opens, highs, lows, closes, ema10, jst_hours, times = session_data[sd_id]
    n = len(closes)
    
    breakdown = above_ema = False
    trigger = None
    sess_low = float('inf')
    breakdown_depth = 0.0
    breakdown_idx = -1
    ema_touches_before = 0  # count closes above EMA before bearish trigger
    trigger_candle_body_pct = 0.0
    trigger_candle_upper_wick_pct = 0.0
    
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
            else:
                continue
        
        # Count EMA touches (closes above EMA) until bearish trigger
        if closes[i] > ema10[i]:
            ema_touches_before += 1
        
        if closes[i] < opens[i] and closes[i] > ema10[i]:
            trigger = i
            body = abs(closes[i] - opens[i])
            range_c = highs[i] - lows[i]
            trigger_candle_body_pct = body / range_c * 100 if range_c > 0 else 50
            trigger_candle_upper_wick_pct = (highs[i] - max(opens[i], closes[i])) / range_c * 100 if range_c > 0 else 0
            break
    
    if trigger is None: continue
    
    # Session gaps (open relative to yest range)
    gap_above_yest = today['open'] - yest['high']
    gap_below_yest = yest['low'] - today['open']
    gap_to_range = max(gap_above_yest, 0) / yest['range_pts'] * 100 if yest['range_pts'] > 0 else 0
    
    entry_level = highs[trigger]
    stop_price = sess_low
    R = entry_level - stop_price
    if R <= 0: continue
    
    entry_bar = None
    for j in range(trigger + 1, n):
        if highs[j] >= entry_level: entry_bar = j; break
    if entry_bar is None: continue
    
    max_r = 0.0
    stopped = False
    for k in range(entry_bar, n):
        peak_r = (highs[k] - entry_level) / R
        max_r = max(max_r, peak_r)
        if lows[k] <= stop_price:
            stopped = True
            break
    if not stopped:
        pnl_close = (closes[-1] - entry_level) / R
        max_r = max(max_r, pnl_close)
    
    trades.append({
        'entry_hour': jst_hours[trigger], 'max_r': max_r, 'stopped': stopped,
        'breakdown_depth': breakdown_depth,
        'ema_slope': (ema10[trigger] - ema10[max(0,trigger-3)]) / ema10[max(0,trigger-3)] * 100 if trigger >= 3 else 0,
        'ema_touches': ema_touches_before,
        'trigger_body_pct': trigger_candle_body_pct,
        'trigger_upper_wick_pct': trigger_candle_upper_wick_pct,
        'yest_range_pct': float(yest['range_pct']),
        'gap_to_range_pct': gap_to_range,
        'bars_from_breakdown': trigger - breakdown_idx,
    })

df = pd.DataFrame(trades)
base = len(df)
print(f'S3 trades: {base}', flush=True)

def simulate(df, target_r=3.0):
    max_r = df['max_r'].values
    stopped = df['stopped'].values.astype(bool)
    close_pnl = np.where(max_r >= target_r, target_r, max_r)
    pnls = np.where(stopped & (max_r < target_r), -1.0, close_pnl)
    return pnls

# ─── TEST ADVANCED FILTERS ─────────────────────────────────────────
results = []

# Baseline with best filter so far: Depth>0.05% + EMA>=0.02% + H9-12
base_mask = (df['breakdown_depth'] > 0.05) & (df['ema_slope'] >= 0.02) & (df['entry_hour'] >= 9) & (df['entry_hour'] < 12)
sub = df[base_mask]
pnls = simulate(sub, 3.0)
results.append({
    'filter': '[BASE] Depth>0.05 + EMA>=0.02 + H9-12',
    'trades': len(sub), 'wr': (pnls > 0).sum() / len(pnls) * 100,
    'avg': pnls.mean(), 'tot': pnls.sum(),
})

# 1. EMA touches before trigger
for lo, hi, label in [(1, 999, '>=1 touch'), (2, 999, '>=2 touches'), (3, 999, '>=3 touches'),
                       (1, 5, '1-5 touches'), (4, 999, '>=4 touches'), (1, 3, '1-3 touches'),
                       (0, 2, '<=2 touches'), (5, 999, '>=5 touches')]:
    sub = df[(df['ema_touches'] >= lo) & (df['ema_touches'] < hi) & base_mask]
    if len(sub) >= 20:
        pnls = simulate(sub, 3.0)
        results.append({
            'filter': f'EMA touches {label}',
            'trades': len(sub), 'wr': (pnls > 0).sum() / len(pnls) * 100,
            'avg': pnls.mean(), 'tot': pnls.sum(),
        })

# 2. Trigger candle body % (bigger body = stronger signal)
for lo, hi, label in [(0, 100, 'Any body'), (50, 100, 'Body>50%'), (60, 100, 'Body>60%'),
                       (70, 100, 'Body>70%'), (30, 70, 'Body30-70%'), (0, 50, 'Body<50%'),
                       (0, 40, 'Body<40%'), (0, 30, 'Body<30%')]:
    if lo == 0 and hi == 100: continue
    sub = df[(df['trigger_body_pct'] >= lo) & (df['trigger_body_pct'] < hi) & base_mask]
    if len(sub) >= 20:
        pnls = simulate(sub, 3.0)
        results.append({
            'filter': f'Body {label}',
            'trades': len(sub), 'wr': (pnls > 0).sum() / len(pnls) * 100,
            'avg': pnls.mean(), 'tot': pnls.sum(),
        })

# 3. Trigger candle upper wick % (short wick = breakout more likely to hold)
for lo, hi, label in [(0, 30, 'Wick<30%'), (0, 50, 'Wick<50%'), (0, 20, 'Wick<20%'),
                       (0, 10, 'Wick<10%'), (30, 100, 'Wick>30%'), (50, 100, 'Wick>50%')]:
    sub = df[(df['trigger_upper_wick_pct'] >= lo) & (df['trigger_upper_wick_pct'] < hi) & base_mask]
    if len(sub) >= 20:
        pnls = simulate(sub, 3.0)
        results.append({
            'filter': f'{label}',
            'trades': len(sub), 'wr': (pnls > 0).sum() / len(pnls) * 100,
            'avg': pnls.mean(), 'tot': pnls.sum(),
        })

# 4. Gap to range % (how high did gap open relative to yest range)
for lo, hi, label in [(0, 999, 'Any gap'), (0, 50, 'Gap<50%'), (0, 30, 'Gap<30%'),
                       (0, 20, 'Gap<20%'), (0, 10, 'Gap<10%'), (50, 999, 'Gap>50%')]:
    if lo == 0 and hi == 999: continue
    sub = df[(df['gap_to_range_pct'] >= lo) & (df['gap_to_range_pct'] < hi) & base_mask]
    if len(sub) >= 20:
        pnls = simulate(sub, 3.0)
        results.append({
            'filter': f'{label}',
            'trades': len(sub), 'wr': (pnls > 0).sum() / len(pnls) * 100,
            'avg': pnls.mean(), 'tot': pnls.sum(),
        })

# 5. Bars from breakdown to trigger
for lo, hi, label in [(0, 10, 'Fast <10 bars'), (0, 5, 'Fast <5 bars'),
                       (10, 999, 'Slow >10 bars'), (5, 15, '5-15 bars'),
                       (15, 999, 'Very slow >15 bars')]:
    sub = df[(df['bars_from_breakdown'] >= lo) & (df['bars_from_breakdown'] < hi) & base_mask]
    if len(sub) >= 20:
        pnls = simulate(sub, 3.0)
        results.append({
            'filter': f'{label}',
            'trades': len(sub), 'wr': (pnls > 0).sum() / len(pnls) * 100,
            'avg': pnls.mean(), 'tot': pnls.sum(),
        })

# ─── BEST COMBO OF ADVANCED FILTERS ───────────────────────────────
# Try: base + EMA touches >= 2 (longer consolidation above EMA)
additional_masks = [
    ('+ touches>=3', df['ema_touches'] >= 3),
    ('+ touches>=2', df['ema_touches'] >= 2),
    ('+ Fast<10 bars', df['bars_from_breakdown'] < 10),
    ('+ Body>60%', df['trigger_body_pct'] > 60),
    ('+ Wick<30%', df['trigger_upper_wick_pct'] < 30),
]
for label, add_mask in additional_masks:
    sub = df[base_mask & add_mask]
    if len(sub) >= 15:
        pnls = simulate(sub, 3.0)
        results.append({
            'filter': f'[BASE] {label}',
            'trades': len(sub), 'wr': (pnls > 0).sum() / len(pnls) * 100,
            'avg': pnls.mean(), 'tot': pnls.sum(),
        })

# ─── REPORT ───────────────────────────────────────────────────────
print(f'\n{"="*120}')
print(f'ADVANCED FILTERS on base (Depth>0.05% + EMA>=0.02% + H9-12)')
print(f'{"="*120}')
print(f'{"Filter":>50s} {"Trades":>6s} {"WR":>6s} {"Avg":>7s} {"Total":>8s}')
print(f'{"-"*50} {"-"*6} {"-"*6} {"-"*7} {"-"*8}')
results.sort(key=lambda x: x['wr'], reverse=True)
for r in results:
    print(f'{r["filter"]:>50s} {r["trades"]:>6d} {r["wr"]:>5.1f}% {r["avg"]:>+6.3f}R {r["tot"]:>+8.1f}R')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
