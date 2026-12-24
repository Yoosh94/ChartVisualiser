"""
S3 — relax filters to increase trade frequency. Show trade-off per filter.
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
    session_data[sd_id] = (opens, highs, lows, closes, ema10, jst_hours)

print(f'Loaded {len(session_data)} sessions ({__import__("time").time()-t0:.1f}s)', flush=True)

# Collect all S3 raw trades with metadata
trades = []
for si, sd_id in enumerate(session_data):
    sd_idx = daily['sd'].tolist().index(sd_id)
    if sd_idx == 0: continue
    today = daily.iloc[sd_idx]; yest = daily.iloc[sd_idx - 1]
    if not (yest['low'] < today['open'] < yest['high']): continue
    opens, highs, lows, closes, ema10, jst_hours = session_data[sd_id]
    n = len(closes)
    breakdown = above_ema = False
    trigger = None; sess_low = float('inf'); bd = 0.0
    for i in range(n):
        sess_low = min(sess_low, lows[i])
        if not breakdown:
            if lows[i] < yest['low']:
                breakdown = True; bd = (yest['low'] - lows[i]) / yest['low'] * 100
            else: continue
        if not above_ema:
            if closes[i] > ema10[i]: above_ema = True
            else: continue
        if closes[i] < opens[i] and closes[i] > ema10[i]:
            trigger = i; break
    if trigger is None: continue
    rng = highs[trigger] - lows[trigger]
    body_pct = abs(closes[trigger] - opens[trigger]) / rng if rng > 0 else 0
    ema_slope = (ema10[trigger] - ema10[max(0,trigger-3)]) / ema10[max(0,trigger-3)] * 100 if trigger >= 3 else 0
    entry_hour = jst_hours[trigger]
    entry_level = highs[trigger]; stop_price = sess_low
    R = entry_level - stop_price
    if R <= 0: continue
    entry_bar = None
    for j in range(trigger + 1, n):
        if highs[j] >= entry_level: entry_bar = j; break
    if entry_bar is None: continue
    max_r = 0.0; stopped = False
    for k in range(entry_bar, n):
        peak_r = (highs[k] - entry_level) / R
        max_r = max(max_r, peak_r)
        if lows[k] <= stop_price: stopped = True; break
    if not stopped:
        pnl_close = (closes[-1] - entry_level) / R
        max_r = max(max_r, pnl_close)
    trades.append({
        'max_r': max_r, 'stopped': stopped,
        'bd': bd, 'ema_slope': ema_slope, 'body_pct': body_pct, 'entry_hour': entry_hour,
    })

df = pd.DataFrame(trades)
print(f'Raw S3 trades: {len(df)}', flush=True)

def simulate(df, target_r):
    max_r = df['max_r'].values
    stopped = df['stopped'].values.astype(bool)
    pnls = np.where(max_r >= target_r, target_r, max_r)
    pnls = np.where(stopped & (max_r < target_r), -1.0, pnls)
    return pnls

# ─── TEST RELAXED FILTER COMBOS ─────────────────────────────────
combos = [
    # (name, mask)
    # Original tight
    ('[ORIG] H9-12 + D>0.05% + E>=0.02% + B<=50%',
     (df['entry_hour']>=9) & (df['entry_hour']<12) & (df['bd']>0.05) & (df['ema_slope']>=0.02) & (df['body_pct']<=0.5)),
    
    # Relax time
    ('H8-12 + D>0.05% + E>=0.02% + B<=50%',
     (df['entry_hour']>=8) & (df['entry_hour']<12) & (df['bd']>0.05) & (df['ema_slope']>=0.02) & (df['body_pct']<=0.5)),
    ('H9-13 + D>0.05% + E>=0.02% + B<=50%',
     (df['entry_hour']>=9) & (df['entry_hour']<13) & (df['bd']>0.05) & (df['ema_slope']>=0.02) & (df['body_pct']<=0.5)),
    ('H8-13 + D>0.05% + E>=0.02% + B<=50%',
     (df['entry_hour']>=8) & (df['entry_hour']<13) & (df['bd']>0.05) & (df['ema_slope']>=0.02) & (df['body_pct']<=0.5)),
    ('H7-14 + D>0.05% + E>=0.02% + B<=50%',
     (df['entry_hour']>=7) & (df['entry_hour']<14) & (df['bd']>0.05) & (df['ema_slope']>=0.02) & (df['body_pct']<=0.5)),
    
    # Relax EMA slope
    ('H9-12 + D>0.05% + E>=0.01% + B<=50%',
     (df['entry_hour']>=9) & (df['entry_hour']<12) & (df['bd']>0.05) & (df['ema_slope']>=0.01) & (df['body_pct']<=0.5)),
    ('H9-12 + D>0.05% + E>=0.00% + B<=50%',
     (df['entry_hour']>=9) & (df['entry_hour']<12) & (df['bd']>0.05) & (df['ema_slope']>=0.00) & (df['body_pct']<=0.5)),
    ('H9-12 + D>0.05% + E>=0.01%',
     (df['entry_hour']>=9) & (df['entry_hour']<12) & (df['bd']>0.05) & (df['ema_slope']>=0.01)),
    
    # Relax depth
    ('H9-12 + D>0.02% + E>=0.02% + B<=50%',
     (df['entry_hour']>=9) & (df['entry_hour']<12) & (df['bd']>0.02) & (df['ema_slope']>=0.02) & (df['body_pct']<=0.5)),
    ('H9-12 + D>0.01% + E>=0.02% + B<=50%',
     (df['entry_hour']>=9) & (df['entry_hour']<12) & (df['bd']>0.01) & (df['ema_slope']>=0.02) & (df['body_pct']<=0.5)),
    ('H9-12 + D>0.0% + E>=0.02% + B<=50%',
     (df['entry_hour']>=9) & (df['entry_hour']<12) & (df['bd']>0) & (df['ema_slope']>=0.02) & (df['body_pct']<=0.5)),
    
    # Relax body
    ('H9-12 + D>0.05% + E>=0.02% + B<=60%',
     (df['entry_hour']>=9) & (df['entry_hour']<12) & (df['bd']>0.05) & (df['ema_slope']>=0.02) & (df['body_pct']<=0.6)),
    ('H9-12 + D>0.05% + E>=0.02% + B<=70%',
     (df['entry_hour']>=9) & (df['entry_hour']<12) & (df['bd']>0.05) & (df['ema_slope']>=0.02) & (df['body_pct']<=0.7)),
    ('H9-12 + D>0.05% + E>=0.02% (no body)',
     (df['entry_hour']>=9) & (df['entry_hour']<12) & (df['bd']>0.05) & (df['ema_slope']>=0.02)),
    
    # Remove depth entirely
    ('H9-12 + E>=0.02% + B<=50%',
     (df['entry_hour']>=9) & (df['entry_hour']<12) & (df['ema_slope']>=0.02) & (df['body_pct']<=0.5)),
    ('H9-12 + E>=0.02%',
     (df['entry_hour']>=9) & (df['entry_hour']<12) & (df['ema_slope']>=0.02)),
    
    # Best trade-off combos
    ('H8-13 + D>0.02% + E>=0.01% + B<=50%',
     (df['entry_hour']>=8) & (df['entry_hour']<13) & (df['bd']>0.02) & (df['ema_slope']>=0.01) & (df['body_pct']<=0.5)),
    ('H8-12 + D>0.02% + E>=0.01% + B<=60%',
     (df['entry_hour']>=8) & (df['entry_hour']<12) & (df['bd']>0.02) & (df['ema_slope']>=0.01) & (df['body_pct']<=0.6)),
]

results = []
for name, mask in combos:
    sub = df[mask]
    if len(sub) < 10: continue
    for target in [2.0, 3.0, 5.0]:
        pnls = simulate(sub, target)
        results.append({
            'filter': name, 'trades': len(sub), 'target': f'{target:.0f}R',
            'wr': (pnls>0).sum()/len(pnls)*100,
            'avg': pnls.mean(), 'tot': pnls.sum(),
        })

# Print organized by filter group
print(f'\n{"="*130}')
print(f'RELAXED FILTERS — each group sorted by trade count')
print(f'{"="*130}')

# Group combos by category
for label_prefix in ['[ORIG]', 'H8', 'H9', 'H7', 'E>', 'D>', 'B', 'no', 'Best']:
    group = [r for r in results if r['target'] == '3R' and r['filter'].startswith(label_prefix)]
    if not group: continue
    group.sort(key=lambda x: x['trades'], reverse=True)
    print(f'\n--- {label_prefix}... (target 3R) ---')
    print(f'{"Filter":>50s} {"Trades":>6s} {"WR":>6s} {"Avg":>7s} {"Total":>8s}')
    for r in group:
        marks = ' <<<' if r['trades'] >= 150 and r['wr'] >= 50 else ''
        print(f'{r["filter"]:>50s} {r["trades"]:>6d} {r["wr"]:>5.1f}% {r["avg"]:>+7.3f}R {r["tot"]:>+8.1f}R{marks}')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
