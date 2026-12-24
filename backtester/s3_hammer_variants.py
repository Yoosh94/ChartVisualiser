"""
S3 — relaxed hammer variants for 3-min candles.
Test varying strictness to find the trade count / WR sweet spot.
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

def candle_metrics(o, h, l, c):
    rng = h - l
    if rng == 0: return 0, 0, 0
    body = abs(c - o) / rng
    upper_wick = (h - max(o, c)) / rng if rng > 0 else 0
    lower_wick = (min(o, c) - l) / rng if rng > 0 else 0
    return body, upper_wick, lower_wick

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

# ─── COLLECT S3 TRADES ─────────────────────────────────────────────
trades = []
for si, sd_id in enumerate(session_data):
    sd_idx = daily['sd'].tolist().index(sd_id)
    if sd_idx == 0: continue
    today = daily.iloc[sd_idx]; yest = daily.iloc[sd_idx - 1]
    if not (yest['low'] < today['open'] < yest['high']): continue
    
    opens, highs, lows, closes, ema10, jst_hours = session_data[sd_id]
    n = len(closes)
    
    breakdown = above_ema = False
    trigger = None
    sess_low = float('inf')
    bd = 0.0
    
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
    ema_slope = (ema10[trigger] - ema10[max(0,trigger-3)]) / ema10[max(0,trigger-3)] * 100 if trigger >= 3 else 0
    entry_hour = jst_hours[trigger]
    if bd <= 0.05 or ema_slope < 0.02 or not (entry_hour >= 9 and entry_hour < 12): continue
    
    body_pct, upper_wick_pct, lower_wick_pct = candle_metrics(opens[trigger], highs[trigger], lows[trigger], closes[trigger])
    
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
        if lows[k] <= stop_price: stopped = True; break
    if not stopped:
        pnl_close = (closes[-1] - entry_level) / R
        max_r = max(max_r, pnl_close)
    
    trades.append({
        'body_pct': body_pct, 'upper_wick_pct': upper_wick_pct, 'lower_wick_pct': lower_wick_pct,
        'max_r': max_r, 'stopped': stopped,
    })

df = pd.DataFrame(trades)
print(f'Base filtered trades: {len(df)}', flush=True)

def simulate(df, target_r):
    max_r = df['max_r'].values
    stopped = df['stopped'].values.astype(bool)
    pnls = np.where(max_r >= target_r, target_r, max_r)
    pnls = np.where(stopped & (max_r < target_r), -1.0, pnls)
    return pnls

# ─── TEST HAMMER VARIANTS ─────────────────────────────────────────
variants = []

# 1. Body size thresholds
for body_max in [0.3, 0.4, 0.5, 0.6, 0.7]:
    sub = df[df['body_pct'] <= body_max]
    pnls = simulate(sub, 3.0)
    variants.append((f'Body<={body_max*100:.0f}%', len(sub), (pnls>0).sum()/len(pnls)*100, pnls.mean(), pnls.sum()))

# 2. Lower wick dominance (lower wick > upper wick by various ratios)
for ratio in [1.0, 1.5, 2.0, 3.0]:
    sub = df[df['lower_wick_pct'] >= df['upper_wick_pct'] * ratio]
    if len(sub) >= 10:
        pnls = simulate(sub, 3.0)
        variants.append((f'LowWick>{ratio:.0f}xUpWick', len(sub), (pnls>0).sum()/len(pnls)*100, pnls.mean(), pnls.sum()))

# 3. Combined: small body + lower wick dominance
for body_max in [0.4, 0.5, 0.6]:
    for wick_ratio in [1.0, 1.5, 2.0]:
        sub = df[(df['body_pct'] <= body_max) & (df['lower_wick_pct'] >= df['upper_wick_pct'] * wick_ratio)]
        if len(sub) >= 15:
            pnls = simulate(sub, 3.0)
            variants.append((f'Body<{body_max*100:.0f}%+LW>{wick_ratio:.0f}xUW', len(sub), 
                           (pnls>0).sum()/len(pnls)*100, pnls.mean(), pnls.sum()))

# 4. Lower wick absolute thresholds (regardless of body)
for lw_min in [0.2, 0.3, 0.4, 0.5, 0.6]:
    sub = df[df['lower_wick_pct'] >= lw_min]
    if len(sub) >= 15:
        pnls = simulate(sub, 3.0)
        variants.append((f'LowWick>={lw_min*100:.0f}%', len(sub), (pnls>0).sum()/len(pnls)*100, pnls.mean(), pnls.sum()))

# 5. Upper wick maximum (cap on rejection above)
for uw_max in [0.1, 0.2, 0.3, 0.4]:
    sub = df[df['upper_wick_pct'] <= uw_max]
    if len(sub) >= 15:
        pnls = simulate(sub, 3.0)
        variants.append((f'UpWick<={uw_max*100:.0f}%', len(sub), (pnls>0).sum()/len(pnls)*100, pnls.mean(), pnls.sum()))

# 6. High lower wick + low upper wick (classic hammer)
for lw_min, uw_max, label in [(0.3, 0.3, 'LW>30%+UW<30%'), (0.4, 0.2, 'LW>40%+UW<20%'), 
                               (0.5, 0.2, 'LW>50%+UW<20%'), (0.3, 0.2, 'LW>30%+UW<20%'),
                               (0.4, 0.3, 'LW>40%+UW<30%'), (0.5, 0.3, 'LW>50%+UW<30%')]:
    sub = df[(df['lower_wick_pct'] >= lw_min) & (df['upper_wick_pct'] <= uw_max)]
    if len(sub) >= 10:
        pnls = simulate(sub, 3.0)
        variants.append((label, len(sub), (pnls>0).sum()/len(pnls)*100, pnls.mean(), pnls.sum()))

# ─── REPORT ───────────────────────────────────────────────────────
print(f'\n{"="*110}')
print(f'HAMMER VARIANTS — target 3R (sorted by total R)')
print(f'{"="*110}')
print(f'{"Variant":>45s} {"Trades":>6s} {"WR":>6s} {"Avg":>7s} {"Total":>8s}')
print(f'{"-"*45} {"-"*6} {"-"*6} {"-"*7} {"-"*8}')
variants.sort(key=lambda x: x[4], reverse=True)
for v in variants:
    print(f'{v[0]:>45s} {v[1]:>6d} {v[2]:>5.1f}% {v[3]:>+6.3f}R {v[4]:>+8.1f}R')

print(f'\n{"="*110}')
print(f'SORTED BY WR')
print(f'{"="*110}')
print(f'{"Variant":>45s} {"Trades":>6s} {"WR":>6s} {"Avg":>7s} {"Total":>8s}')
print(f'{"-"*45} {"-"*6} {"-"*6} {"-"*7} {"-"*8}')
variants.sort(key=lambda x: x[2], reverse=True)
for v in variants:
    print(f'{v[0]:>45s} {v[1]:>6d} {v[2]:>5.1f}% {v[3]:>+6.3f}R {v[4]:>+8.1f}R')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
