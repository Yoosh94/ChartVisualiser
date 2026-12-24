"""
3 strategies with wide stops. For each trade: track max R reached (highest favorable excursion),
then show what % hit each R level — broken down by entry hour and strategy.
Wide stop = day's low/high from session start to trigger.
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

# ─── TRADE RECORD ───────────────────────────────────────────────────
# For each trade: strategy, entry_hour, max_R_reached, pnl_at_close
trades = []

# ─── S1: GAP UP LONG ───────────────────────────────────────────────
for si, sd_id in enumerate(session_data):
    sd_idx = daily['sd'].tolist().index(sd_id)
    if sd_idx == 0: continue
    today = daily.iloc[sd_idx]; yest = daily.iloc[sd_idx - 1]
    if today['open'] <= yest['high']: continue
    
    opens, highs, lows, closes, ema10, jst_hours, times = session_data[sd_id]
    n = len(closes)
    
    levels = [yest['high']]
    levels.append(yest['close'] if yest['bullish'] else yest['open'])
    
    retraced = ema_crossed = False
    trigger = entry_level = stop_price = None
    sess_low = float('inf')
    
    for i in range(n):
        sess_low = min(sess_low, lows[i])
        if not retraced:
            if any(lows[i] <= l for l in levels): retraced = True
            else: continue
        if not ema_crossed:
            if closes[i] > ema10[i]: ema_crossed = True
            else: continue
        if closes[i] < opens[i] and closes[i] > ema10[i]:
            trigger = i; entry_level = highs[i]; stop_price = sess_low
            break
    
    if trigger is None: continue
    entry_fill = entry_level
    R = entry_fill - stop_price
    if R <= 0: continue
    
    # Find breakout (first candle where high >= entry)
    entry_bar = None
    for j in range(trigger + 1, n):
        if highs[j] >= entry_fill: entry_bar = j; break
    if entry_bar is None: continue
    
    # Track best R reached (peak favorable excursion), then check stop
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
    
    trades.append({'strat': 1, 'entry_hour': jst_hours[trigger], 'max_r': round(float(max_r), 3), 'stopped': stopped, 'sd': sd_id})

# ─── S2: HIGH BREAK SHORT ──────────────────────────────────────────
for si, sd_id in enumerate(session_data):
    sd_idx = daily['sd'].tolist().index(sd_id)
    if sd_idx == 0: continue
    today = daily.iloc[sd_idx]; yest = daily.iloc[sd_idx - 1]
    if not (yest['low'] < today['open'] < yest['high']): continue
    
    opens, highs, lows, closes, ema10, jst_hours, times = session_data[sd_id]
    n = len(closes)
    
    breakout = below_ema = False
    trigger = entry_level = stop_price = None
    sess_high = -float('inf')
    
    for i in range(n):
        sess_high = max(sess_high, highs[i])
        if not breakout:
            if highs[i] > yest['high']: breakout = True
            else: continue
        if not below_ema:
            if closes[i] < ema10[i]: below_ema = True
            else: continue
        if closes[i] > opens[i] and closes[i] < ema10[i]:
            trigger = i; entry_level = lows[i]; stop_price = sess_high
            break
    
    if trigger is None: continue
    entry_fill = entry_level
    R = stop_price - entry_fill
    if R <= 0: continue
    
    entry_bar = None
    for j in range(trigger + 1, n):
        if lows[j] <= entry_fill: entry_bar = j; break
    if entry_bar is None: continue
    
    max_r = 0.0
    stopped = False
    for k in range(entry_bar, n):
        peak_r = (entry_fill - lows[k]) / R
        max_r = max(max_r, peak_r)
        if highs[k] >= stop_price:
            stopped = True
            break
    if not stopped:
        pnl_close = (entry_fill - closes[-1]) / R
        max_r = max(max_r, pnl_close)
    
    trades.append({'strat': 2, 'entry_hour': jst_hours[trigger], 'max_r': round(float(max_r), 3), 'stopped': stopped, 'sd': sd_id})

# ─── S3: LOW BREAK LONG ────────────────────────────────────────────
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
    
    for i in range(n):
        sess_low = min(sess_low, lows[i])
        if not breakdown:
            if lows[i] < yest['low']: breakdown = True
            else: continue
        if not above_ema:
            if closes[i] > ema10[i]: above_ema = True
            else: continue
        if closes[i] < opens[i] and closes[i] > ema10[i]:
            trigger = i; entry_level = highs[i]; stop_price = sess_low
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
    
    trades.append({'strat': 3, 'entry_hour': jst_hours[trigger], 'max_r': round(float(max_r), 3), 'stopped': stopped, 'sd': sd_id})

df = pd.DataFrame(trades)
strat_names = {1: 'S1 GapUpLong', 2: 'S2 HighBreakShort', 3: 'S3 LowBreakLong'}

# ─── REPORT: R DISTRIBUTION BY HOUR ─────────────────────────────────
R_LEVELS = [-1.0, 0.0, 0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0, 10.0, 999.0]
R_LABELS = ['<0R', '0-0.5R', '0.5-1R', '1-1.5R', '1.5-2R', '2-3R', '3-4R', '4-5R', '5-10R', '10+R']

for sid in [1, 2, 3]:
    sub = df[df['strat'] == sid]
    print(f'\n{"="*120}')
    print(f'{strat_names[sid]} — {len(sub)} trades')
    print(f'{":":>8s} {"All":>8s} {"H7":>8s} {"H8":>8s} {"H9":>8s} {"H10":>8s} {"H11":>8s} {"H12":>8s} {"H13":>8s} {"H14":>8s} {"H15":>8s} {"H16":>8s} {"H17":>8s}')
    print(f'{"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8}')
    
    # % that reached each R level
    for ri in range(len(R_LABELS)):
        lo = R_LEVELS[ri]
        hi = R_LEVELS[ri+1]
        label = R_LABELS[ri]
        
        def pct_in_range(data, lo, hi):
            if len(data) == 0: return '-'
            cnt = ((data >= lo) & (data < hi)).sum()
            return f'{cnt/len(data)*100:>5.1f}%'
        
        # All
        all_pct = pct_in_range(sub['max_r'], lo, hi)
        
        # By hour
        hr_pcts = []
        for hr in range(7, 18):
            hdata = sub[(sub['entry_hour'] >= hr) & (sub['entry_hour'] < hr + 1)]['max_r']
            if len(hdata) > 0:
                hr_pcts.append(pct_in_range(hdata, lo, hi))
            else:
                hr_pcts.append('  -  ')
        
        print(f'{label:>8s} {all_pct:>8s} {" ".join(f"{x:>8s}" for x in hr_pcts)}')
    
    # Cumulative (hit at least X R)
    print(f'{"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8} {"-"*8}')
    for hit_r in [0.0, 0.5, 1.0, 1.5, 2.0, 3.0, 5.0]:
        def cum_pct(data, level):
            if len(data) == 0: return '-'
            return f'{(data >= level).sum()/len(data)*100:>5.1f}%'
        
        all_pct = cum_pct(sub['max_r'], hit_r)
        hr_pcts = []
        for hr in range(7, 18):
            hdata = sub[(sub['entry_hour'] >= hr) & (sub['entry_hour'] < hr + 1)]['max_r']
            if len(hdata) > 0:
                hr_pcts.append(cum_pct(hdata, hit_r))
            else:
                hr_pcts.append('  -  ')
        
        print(f' >= {hit_r:>3.1f}R {all_pct:>8s} {" ".join(f"{x:>8s}" for x in hr_pcts)}')
    
    print(f'  Trades: {len(sub):>8d}', end='')
    for hr in range(7, 18):
        cnt = ((sub['entry_hour'] >= hr) & (sub['entry_hour'] < hr + 1)).sum()
        print(f'{cnt:>8d}', end='')
    print()

# ─── SUMMARY: BEST TARGET PER STRATEGY ─────────────────────────────
print(f'\n{"="*120}')
print(f'BEST FIXED TARGET PER STRATEGY (simulated PnL)')
print(f'{"="*120}')
for sid in [1, 2, 3]:
    sub = df[df['strat'] == sid]
    if len(sub) == 0: continue
    print(f'\n  {strat_names[sid]} ({len(sub)} trades):')
    print(f'  {"Target":>8s}  {"Win%":>6s}  {"AvgR":>8s}  {"TotalR":>8s}')
    # Simulate each target (stop = -1R if stopped, else close PnL)
    for tg in [0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0]:
        max_r = sub['max_r'].values
        stopped = sub['stopped'].values.astype(bool)
        close_pnl = np.where(max_r >= tg, tg, max_r)
        pnls = np.where(stopped & (max_r < tg), -1.0, close_pnl)
        wr = (pnls > 0).sum() / len(pnls) * 100
        print(f'  {tg:>4.1f}R: {wr:>5.1f}%  {pnls.mean():>+7.3f}R  {pnls.sum():>+8.1f}R')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
