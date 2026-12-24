"""Check actual PnL distribution for best bullish combos."""
import pandas as pd, numpy as np, time, sys, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')
sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
t0 = time.time()

print('Loading...', flush=True)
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
data['jst_hour'] = data['jst'].dt.hour
data['jst_min'] = data['jst'].dt.hour * 60 + data['jst'].dt.minute
data['jst_date'] = data['jst'].dt.date
data['session_date'] = data['jst_date'].astype(object)
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)
data['jst_min_fe'] = data['jst_min'].astype(float)
for sd, grp in data.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    if roll.any(): data.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440

T07, T09 = 420, 540

# One trade per session for break_asia_high + sl_3pct + time_06am (hold to 06:00)
pnls = []
for sd, grp in data.groupby('session_date'):
    sc = grp.sort_values('jst_min_fe').reset_index(drop=True)
    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(asia) < 3: continue
    asia_high = asia['high'].max()
    trigger = sc[(sc['jst_min']>=T09)&(sc['high']>asia_high)]
    if len(trigger) == 0: continue
    eidx = trigger.index[0]; ep = trigger.iloc[0].open
    
    post = sc.iloc[eidx+1:].reset_index(drop=True)
    if len(post) < 2: continue
    highs = post['high'].values; lows = post['low'].values
    closes = post['close'].values; jst_fe = post['jst_min_fe'].values
    n = len(highs); exit_idx = n - 1
    
    sp = ep * 0.97  # sl_3pct
    si = np.where(lows <= sp)[0]
    si = si[0] if len(si) > 0 else n
    
    target_2r = ep * (1 + 0.03 * 2)  # rr_2R
    target_1pct = ep * 1.01  # profit_1_0
    
    rr_hit = np.where(highs[:si+1] >= target_2r)[0]
    p1_hit = np.where(highs[:si+1] >= target_1pct)[0]
    
    if si < exit_idx:
        exit_idx = si; exit_reason = 'stop'
    # Check rr target
    if len(rr_hit) > 0 and rr_hit[0] < exit_idx:
        exit_idx = rr_hit[0]; exit_reason = 'rr_2R'
    # Check 1% profit target
    if len(p1_hit) > 0 and p1_hit[0] < exit_idx:
        exit_idx = p1_hit[0]; exit_reason = 'profit_1pct'
    # If neither hit, exit at session close (18:00 next day = jst_min_fe >= 1620)
    time_03am = np.where(jst_fe >= 1620)[0]
    if len(time_03am) > 0 and time_03am[0] < exit_idx:
        exit_idx = time_03am[0]; exit_reason = 'time_03am'
    # Also check session close (06:00 next day = 1800)
    time_06am = np.where(jst_fe >= 1800)[0]
    if len(time_06am) > 0 and time_06am[0] < exit_idx:
        exit_idx = time_06am[0]; exit_reason = 'time_06am'

    xp = sp if exit_reason == 'stop' else closes[min(exit_idx, n-1)]
    pnl = (xp - ep) / ep * 100
    pnls.append({'exit_reason': exit_reason, 'pnl': pnl})

df = pd.DataFrame(pnls)
arr = df['pnl'].values

print(f'Total trades: {len(df)}')
print(f'WR: {(arr>0).mean()*100:.1f}%')
print(f'Avg PnL: {arr.mean():+.3f}%')
print(f'Total: {arr.sum():+.1f}%')
print(f'Stdev: {arr.std():.3f}%')

print('\n=== EXIT REASON BREAKDOWN ===')
for reason, grp in df.groupby('exit_reason'):
    garr = grp['pnl'].values
    print(f'  {reason:<15s}: T={len(grp):>3d}  WR={(garr>0).mean()*100:>5.1f}%  '
          f'avg={garr.mean():>+6.3f}%  tot={garr.sum():>+7.1f}%  '
          f'min={garr.min():+.2f}%  max={garr.max():+.2f}%')

WINNERS = arr[arr > 0]
LOSERS = arr[arr <= 0]
print(f'\n=== WINNER STATS ===')
print(f'Count: {len(WINNERS)}')
print(f'Avg: {WINNERS.mean():+.3f}%')
print(f'Median: {np.median(WINNERS):+.3f}%')
print(f'Min: {WINNERS.min():+.3f}%')
print(f'Max: {WINNERS.max():+.3f}%')
print(f'P10: {np.percentile(WINNERS, 10):+.3f}%')
print(f'P25: {np.percentile(WINNERS, 25):+.3f}%')
print(f'P75: {np.percentile(WINNERS, 75):+.3f}%')
print(f'P90: {np.percentile(WINNERS, 90):+.3f}%')

print(f'\n=== LOSER STATS ===')
print(f'Count: {len(LOSERS)}')
print(f'Avg: {LOSERS.mean():+.3f}%')
print(f'Median: {np.median(LOSERS):+.3f}%')
print(f'Min: {LOSERS.min():+.3f}%')
print(f'Max: {LOSERS.max():+.3f}%')
print(f'P10: {np.percentile(LOSERS, 10):+.3f}%')
print(f'P25: {np.percentile(LOSERS, 25):+.3f}%')
print(f'P75: {np.percentile(LOSERS, 75):+.3f}%')
print(f'P90: {np.percentile(LOSERS, 90):+.3f}%')

# How many actually hit the 2R target?
rr_count = (df['exit_reason'] == 'rr_2R').sum()
print(f'\nHit 2R target: {rr_count} / {len(df)} ({rr_count/len(df)*100:.1f}%)')

print(f'Time: {time.time()-t0:.1f}s')
