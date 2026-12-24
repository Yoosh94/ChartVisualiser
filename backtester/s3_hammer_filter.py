"""
Add hammer/inverse hammer filter to S3 LowBreakLong.
Trigger candle (bearish, above EMA) must be a hammer pattern.
Long lower wick = rejection of lows = bullish signal, ideal for long entry.

Hammer definition (bearish candle):
  - Body < 30% of total range
  - Lower wick >= 2x body  
  - Upper wick < body (or < 30% of range)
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
daily['range_pts'] = daily['high'] - daily['low']
daily['range_pct'] = daily['range_pts'] / daily['open'] * 100

def compute_ema(values, n=10):
    k = 2 / (n + 1)
    ema = np.zeros(len(values))
    ema[0] = values[0]
    for i in range(1, len(values)):
        ema[i] = values[i] * k + ema[i-1] * (1 - k)
    return ema

def is_hammer(o, h, l, c, body_thresh=0.30, wick_ratio=2.0):
    """Bearish candle with long lower wick = rejection of lows."""
    rng = h - l
    if rng == 0: return False
    body = abs(c - o)
    if body / rng > body_thresh: return False  # body too big
    lower_wick = min(o, c) - l
    upper_wick = h - max(o, c)
    if lower_wick < body * wick_ratio: return False  # lower wick not long enough
    if upper_wick > body: return False  # upper wick should be small
    return True

def is_inverse_hammer(o, h, l, c, body_thresh=0.30, wick_ratio=2.0):
    """Bullish candle with long upper wick = rejection of highs."""
    rng = h - l
    if rng == 0: return False
    body = abs(c - o)
    if body / rng > body_thresh: return False
    upper_wick = h - max(o, c)
    lower_wick = min(o, c) - l
    if upper_wick < body * wick_ratio: return False
    if lower_wick > body: return False
    return True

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

# ─── COLLECT S3 TRADES ─────────────────────────────────────────────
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
    is_hammer_candle = False
    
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
        
        # Trigger: bearish candle with close above EMA
        if closes[i] < opens[i] and closes[i] > ema10[i]:
            trigger = i
            is_hammer_candle = is_hammer(opens[i], highs[i], lows[i], closes[i])
            break
    
    if trigger is None: continue
    
    ema_slope = (ema10[trigger] - ema10[max(0,trigger-3)]) / ema10[max(0,trigger-3)] * 100 if trigger >= 3 else 0
    entry_hour = jst_hours[trigger]
    
    # Apply standard filters
    if breakdown_depth <= 0.05: continue
    if ema_slope < 0.02: continue
    if not (entry_hour >= 9 and entry_hour < 12): continue
    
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
        'is_hammer': is_hammer_candle,
        'max_r': max_r, 'stopped': stopped,
        'breakdown_depth': breakdown_depth,
        'ema_slope': ema_slope,
        'entry_hour': entry_hour,
        'yest_range_pct': float(yest['range_pct']),
        'sd': sd_id,
    })

df = pd.DataFrame(trades)
print(f'Total filtered trades: {len(df)}')
print(f'  Of which hammer candles: {df["is_hammer"].sum()}')

# ─── COMPARE ────────────────────────────────────────────────────────
def simulate(df, target_r):
    max_r = df['max_r'].values
    stopped = df['stopped'].values.astype(bool)
    close_pnl = np.where(max_r >= target_r, target_r, max_r)
    pnls = np.where(stopped & (max_r < target_r), -1.0, close_pnl)
    return pnls

print(f'\n{"="*100}')
print(f'NO HAMMER FILTER (all candles) — {len(df)} trades')
print(f'{"="*100}')
for target in [2.0, 3.0, 5.0]:
    pnls = simulate(df, target)
    wr = (pnls > 0).sum() / len(pnls) * 100
    print(f'  Target {target:>3.0f}R: WR={wr:>5.1f}%  Avg={pnls.mean():>+7.3f}R  Total={pnls.sum():>+8.1f}R')

print(f'\n{"="*100}')
print(f'HAMMER ONLY — {df["is_hammer"].sum()} trades')
print(f'{"="*100}')
sub = df[df['is_hammer']].copy()
for target in [2.0, 3.0, 5.0]:
    pnls = simulate(sub, target)
    wr = (pnls > 0).sum() / len(pnls) * 100
    print(f'  Target {target:>3.0f}R: WR={wr:>5.1f}%  Avg={pnls.mean():>+7.3f}R  Total={pnls.sum():>+8.1f}R')

print(f'\n{"="*100}')
print(f'NOT HAMMER (removed) — {(~df["is_hammer"]).sum()} trades that would be filtered out')
print(f'{"="*100}')
sub = df[~df['is_hammer']].copy()
for target in [2.0, 3.0, 5.0]:
    pnls = simulate(sub, target)
    wr = (pnls > 0).sum() / len(pnls) * 100
    print(f'  Target {target:>3.0f}R: WR={wr:>5.1f}%  Avg={pnls.mean():>+7.3f}R  Total={pnls.sum():>+8.1f}R')

# ─── TEST WICK RATIO SENSITIVITY ──────────────────────────────────
print(f'\n{"="*100}')
print(f'HAMMER WICK RATIO SENSITIVITY (target 3R)')
print(f'{"="*100}')
print(f'{"Ratio":>10s} {"Trades":>6s} {"WR":>6s} {"Avg":>7s} {"Total":>8s}')
print(f'{"-"*10} {"-"*6} {"-"*6} {"-"*7} {"-"*8}')
for ratio in [1.5, 2.0, 2.5, 3.0, 4.0]:
    hammers = []
    for sd_id in session_data:
        sd_idx = daily['sd'].tolist().index(sd_id)
        if sd_idx == 0: continue
        today = daily.iloc[sd_idx]; yest = daily.iloc[sd_idx - 1]
        if not (yest['low'] < today['open'] < yest['high']): continue
        opens, highs, lows, closes, ema10, jst_hours, times = session_data[sd_id]
        n = len(closes)
        breakdown = above_ema = False
        trigger = None; sess_low = float('inf'); bd = 0.0; bd_idx = -1
        for i in range(n):
            sess_low = min(sess_low, lows[i])
            if not breakdown:
                if lows[i] < yest['low']:
                    breakdown = True; bd_idx = i; bd = (yest['low'] - lows[i]) / yest['low'] * 100
                else: continue
            if not above_ema:
                if closes[i] > ema10[i]: above_ema = True
                else: continue
            if closes[i] < opens[i] and closes[i] > ema10[i]:
                trigger = i; break
        if trigger is None: continue
        ema_slope = (ema10[trigger] - ema10[max(0,trigger-3)]) / ema10[max(0,trigger-3)] * 100 if trigger >= 3 else 0
        if bd <= 0.05 or ema_slope < 0.02 or not (jst_hours[trigger] >= 9 and jst_hours[trigger] < 12): continue
        if is_hammer(opens[trigger], highs[trigger], lows[trigger], closes[trigger], body_thresh=0.30, wick_ratio=ratio):
            hammers.append(True)
        else:
            hammers.append(False)
    n_hammer = sum(hammers)
    if n_hammer >= 10:
        # Same simulate but on the fly
        print(f'  ratio={ratio:>3.1f}: {n_hammer:>5d} trades (out of {len(hammers)})')
    else:
        print(f'  ratio={ratio:>3.1f}: {n_hammer:>5d} trades — too few')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
