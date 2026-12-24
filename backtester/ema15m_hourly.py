"""
Analyze EMA-15m reversal trades by entry hour — find which hours to filter out.
"""
import pandas as pd, numpy as np, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
t0 = __import__('time').time()
STOP_BUFFER = 100.0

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
data['sd'] = data['jst_date'].astype(str)
data.loc[data['jst'].dt.hour < 7, 'sd'] = (data['jst_date'] - timedelta(days=1)).astype(str)

trades = []
for sd_id, grp in data.groupby('sd', sort=False):
    grp = grp.sort_values('jst_min')
    ohlc = grp.set_index('time').resample('15min').agg(
        open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')
    ).dropna()
    n = len(ohlc)
    if n < 12: continue
    
    opens = ohlc['open'].values.astype(float)
    highs = ohlc['high'].values.astype(float)
    lows = ohlc['low'].values.astype(float)
    closes = ohlc['close'].values.astype(float)
    jst_t = pd.to_datetime(ohlc.index.values) + timedelta(hours=9)
    jst_hrs = jst_t.hour + jst_t.minute / 60
    
    k = 2 / (10 + 1)
    ema10 = np.zeros(n)
    ema10[0] = closes[0]
    for i in range(1, n):
        ema10[i] = closes[i] * k + ema10[i-1] * (1 - k)
    
    last_close = closes[-1]
    
    i = 1
    while i < n:
        # LONG
        if closes[i-1] <= ema10[i-1] and closes[i] > ema10[i]:
            j = i
            found = False
            while j < n:
                if closes[j] < ema10[j]:
                    i = j; break
                if closes[j] < opens[j] and closes[j] > ema10[j]:
                    entry = highs[j]; stop = lows[j] - STOP_BUFFER
                    R_unit = entry - stop
                    if R_unit > 0 and jst_hrs[j] >= 9:
                        for k in range(j + 1, n):
                            if highs[k] >= entry:
                                max_r = 0.0; stopped = False
                                for m in range(k, n):
                                    pr = (highs[m] - entry) / R_unit
                                    max_r = max(max_r, pr)
                                    if lows[m] <= stop:
                                        stopped = True; exit_r = -1.0; break
                                if not stopped:
                                    exit_r = (last_close - entry) / R_unit
                                    max_r = max(max_r, exit_r)
                                trades.append({
                                    'dir': 'LONG', 'entry_hr': jst_hrs[k],
                                    'max_r': max_r, 'pnl': exit_r, 'stopped': stopped,
                                })
                                break
                    found = True; i = j + 1; break
                j += 1
            if found: continue
            i += 1
        # SHORT
        elif closes[i-1] >= ema10[i-1] and closes[i] < ema10[i]:
            j = i
            found = False
            while j < n:
                if closes[j] > ema10[j]:
                    i = j; break
                if closes[j] > opens[j] and closes[j] < ema10[j]:
                    entry = lows[j]; stop = highs[j] + STOP_BUFFER
                    R_unit = stop - entry
                    if R_unit > 0 and jst_hrs[j] >= 9:
                        for k in range(j + 1, n):
                            if lows[k] <= entry:
                                max_r = 0.0; stopped = False
                                for m in range(k, n):
                                    pr = (entry - lows[m]) / R_unit
                                    max_r = max(max_r, pr)
                                    if highs[m] >= stop:
                                        stopped = True; exit_r = -1.0; break
                                if not stopped:
                                    exit_r = (entry - last_close) / R_unit
                                    max_r = max(max_r, exit_r)
                                trades.append({
                                    'dir': 'SHORT', 'entry_hr': jst_hrs[k],
                                    'max_r': max_r, 'pnl': exit_r, 'stopped': stopped,
                                })
                                break
                    found = True; i = j + 1; break
                j += 1
            if found: continue
            i += 1
        else:
            i += 1

df = pd.DataFrame(trades)
print(f'Total trades: {len(df)} ({__import__("time").time()-t0:.1f}s)', flush=True)

def simulate(df, target_r):
    pnls = np.where(df['max_r'].values >= target_r, target_r, df['pnl'].values)
    return pnls

# ─── PNL BY ENTRY HOUR ────────────────────────────────────────────
print(f'\n{"="*110}')
print(f'PNL BY ENTRY HOUR — ALL (target 2.5R)')
print(f'{"="*110}')
print(f'{"Hour":>5s} {"Trades":>6s} {"WR":>6s} {"AvgR":>7s} {"TotalR":>8s} {"Stopped":>7s} {"%ofAll":>6s}')
print(f'{"-"*5} {"-"*6} {"-"*6} {"-"*7} {"-"*8} {"-"*7} {"-"*6}')

hourly = []
for hr in sorted(df['entry_hr'].unique()):
    sub = df[df['entry_hr'] == hr]
    pnls = simulate(sub, 2.5)
    wr = (pnls > 0).sum() / len(pnls) * 100
    hourly.append({
        'hour': f'{int(hr):02d}:{int((hr%1)*60):02d}',
        'hr_val': hr,
        'trades': len(sub),
        'wr': wr,
        'avg': pnls.mean(),
        'tot': pnls.sum(),
        'stopped_pct': sub['stopped'].mean() * 100,
        'pct_all': len(sub) / len(df) * 100,
    })

hourly.sort(key=lambda x: x['tot'])
for h in hourly:
    print(f'{h["hour"]:>5s} {h["trades"]:>6d} {h["wr"]:>5.1f}% {h["avg"]:>+7.3f}R {h["tot"]:>+8.1f}R {h["stopped_pct"]:>6.1f}% {h["pct_all"]:>5.1f}%')

# Split by direction
for direction in ['LONG', 'SHORT']:
    sub_dir = df[df['dir'] == direction]
    if len(sub_dir) < 50: continue
    print(f'\n{"="*110}')
    print(f'PNL BY ENTRY HOUR — {direction} only (target 2.5R)')
    print(f'{"="*110}')
    print(f'{"Hour":>5s} {"Trades":>6s} {"WR":>6s} {"AvgR":>7s} {"TotalR":>8s} {"Stopped":>7s} {"%ofDir":>7s}')
    print(f'{"-"*5} {"-"*6} {"-"*6} {"-"*7} {"-"*8} {"-"*7} {"-"*7}')
    
    hrly_dir = []
    for hr in sorted(sub_dir['entry_hr'].unique()):
        sub = sub_dir[sub_dir['entry_hr'] == hr]
        pnls = simulate(sub, 2.5)
        wr = (pnls > 0).sum() / len(pnls) * 100
        hrly_dir.append({
            'hour': f'{int(hr):02d}:{int((hr%1)*60):02d}',
            'hr_val': hr,
            'trades': len(sub), 'wr': wr,
            'avg': pnls.mean(), 'tot': pnls.sum(),
            'stopped_pct': sub['stopped'].mean() * 100,
            'pct_dir': len(sub) / len(sub_dir) * 100,
        })
    
    hrly_dir.sort(key=lambda x: x['tot'])
    for h in hrly_dir:
        print(f'{h["hour"]:>5s} {h["trades"]:>6d} {h["wr"]:>5.1f}% {h["avg"]:>+7.3f}R {h["tot"]:>+8.1f}R {h["stopped_pct"]:>6.1f}% {h["pct_dir"]:>6.1f}%')

# ─── BEST / WORST HOURS SUMMARY ──────────────────────────────────
print(f'\n{"="*110}')
print(f'WORST HOURS (sorted by total R ascending)')
print(f'{"="*110}')
hourly.sort(key=lambda x: x['tot'])
for h in hourly[:8]:
    print(f'  {h["hour"]:>5s}: {h["trades"]:>5d} trades, WR={h["wr"]:>5.1f}%, Avg={h["avg"]:>+7.3f}R, Total={h["tot"]:>+8.1f}R, Stop={h["stopped_pct"]:>5.1f}%')

print(f'\nBEST HOURS (sorted by total R descending)')
hourly.sort(key=lambda x: x['tot'], reverse=True)
for h in hourly[:8]:
    print(f'  {h["hour"]:>5s}: {h["trades"]:>5d} trades, WR={h["wr"]:>5.1f}%, Avg={h["avg"]:>+7.3f}R, Total={h["tot"]:>+8.1f}R, Stop={h["stopped_pct"]:>5.1f}%')

# ─── FILTER OUT WORST HOURS ──────────────────────────────────────
print(f'\n{"="*110}')
print(f'FILTER OUT WORST HOURS — progressive removal')
print(f'{"="*110}')

# Find hours with negative total R
neg_hours = [h['hr_val'] for h in hourly if h['tot'] < 0]
print(f'Hours with negative PnL: {[f"{int(h):02d}:{int((h%1)*60):02d}" for h in neg_hours]}')

for filter_worst in [True, False]:
    if filter_worst and neg_hours:
        sub = df[~df['entry_hr'].isin(neg_hours)]
        label = f'Removed {len(neg_hours)} negative hours'
    elif not filter_worst:
        sub = df
        label = 'All hours'
    else:
        continue
    
    print(f'\n--- {label} ({len(sub)} trades) ---')
    for target in [0.5, 1.0, 2.0, 2.5, 3.0]:
        pnls = simulate(sub, target)
        wr = (pnls > 0).sum() / len(pnls) * 100
        print(f'  Target {target:>3.1f}R: WR={wr:>5.1f}%  Avg={pnls.mean():>+7.3f}R  Total={pnls.sum():>+8.1f}R')
    
    # Year by year at best target
    # Re-run with session data for year-by-year
    # Actually let me skip this since we don't have year data in the trades
    # Just show the filtered version

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
