"""
Combined Short + Long strategy.
Short: break_2h_low + ema_c30 + sl_3pct + time_06 (S2 — 62.4% WR)
Long:  break_asia_high + rr_2R + sl_3pct (L3 — 56.8% WR, +224.8R)
Also test Long L1 (61% WR) as alternative.
Also check if both trigger same day.
"""
import pandas as pd, numpy as np, time, sys, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')
sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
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
data['15m_key'] = data['jst'].dt.floor('15min')

for sd, grp in data.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    if roll.any(): data.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440

# 15m candles
c15 = data.groupby(['session_date','15m_key']).agg(
    jst=('jst','first'), open=('open','first'),
    high=('high','max'), low=('low','min'),
    close=('close','last'),
).reset_index()
c15['jst_min'] = c15['jst'].dt.hour * 60 + c15['jst'].dt.minute
for sd, grp in c15.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    c15.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440
c15['ema10'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=10, adjust=False).mean())
print(f'  {len(data):,} rows, {len(c15):,} 15m candles', flush=True)

T07, T09 = 420, 540

# =====================================================================
# SHORT TRADES (S2)
# =====================================================================
print('\nComputing short trades (S2)...', flush=True)
short_trades = []
for sd, grp in data.groupby('session_date'):
    sc = grp.sort_values('jst_min_fe').reset_index(drop=True)
    # Asia window
    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(asia) < 3: continue
    asia_low = asia['low'].min()
    asia_open = asia.iloc[0].open; asia_close = asia.iloc[-1].close
    
    # EMA filter: first 5 post-09:00 15m candles below EMA10
    sc15 = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    post9 = sc15[sc15['jst_min_fe'] >= T09].head(5)
    ema_ok = len(post9) >= 5 and (post9['close'] < post9['ema10']).all()
    
    # C30 bearish filter
    c30 = sc[(sc['jst_min']>=540)&(sc['jst_min']<570)]
    c30_bear = len(c30) >= 3 and c30.iloc[-1].close < c30.iloc[0].open
    
    if not (ema_ok and c30_bear): continue
    
    # Entry
    trigger = sc[(sc['jst_min']>=T09)&(sc['low']<asia_low)]
    if len(trigger) == 0: continue
    eidx = trigger.index[0]; ep = trigger.iloc[0].open
    
    post = sc.iloc[eidx+1:].reset_index(drop=True)
    if len(post) < 2: continue
    highs = post['high'].values; closes = post['close'].values
    jst_fe = post['jst_min_fe'].values; n = len(highs)
    
    exit_idx = n - 1; exit_reason = 'close'
    
    sp = ep * 1.03  # sl_3pct for short (3% ABOVE entry)
    si = np.where(highs >= sp)[0]
    si = si[0] if len(si) > 0 else n
    if si < exit_idx:
        exit_idx = si; exit_reason = 'stop'
    
    # Time exit at 06:00 next day (jst_min_fe >= 1800)
    ti = np.where(jst_fe >= 1800)[0]
    if len(ti) > 0 and ti[0] < exit_idx:
        exit_idx = ti[0]; exit_reason = 'time'
    
    xp = sp if exit_reason == 'stop' else closes[min(exit_idx, n-1)]
    pnl = (ep - xp) / ep * 100
    
    short_trades.append({
        'sd': sd, 'direction': 'short', 'entry_time': sc.loc[eidx, 'jst'],
        'pnl': round(pnl, 3), 'reason': exit_reason
    })

print(f'  Short trades: {len(short_trades)}')

# =====================================================================
# LONG TRADES (L3 — rr_2R, best total)
# =====================================================================
print('Computing long trades (L3)...', flush=True)
long_trades_l3 = []
for sd, grp in data.groupby('session_date'):
    sc = grp.sort_values('jst_min_fe').reset_index(drop=True)
    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(asia) < 3: continue
    trigger = sc[(sc['jst_min']>=T09)&(sc['high']>asia['high'].max())]
    if len(trigger) == 0: continue
    eidx = trigger.index[0]; ep = trigger.iloc[0].open
    
    post = sc.iloc[eidx+1:].reset_index(drop=True)
    if len(post) < 2: continue
    highs = post['high'].values; lows = post['low'].values
    closes = post['close'].values; n = len(highs)
    
    exit_idx = n - 1; exit_reason = 'close'
    
    sp = ep * 0.97
    si = np.where(lows <= sp)[0]
    si = si[0] if len(si) > 0 else n
    if si < exit_idx:
        exit_idx = si; exit_reason = 'stop'
    
    # RR target at 2× stop distance
    r_dist = abs(ep - sp) / ep
    tp = ep * (1 + r_dist * 2.0)
    hit = np.where(highs[:exit_idx+1] >= tp)[0]
    if len(hit) > 0 and hit[0] < exit_idx:
        exit_idx = hit[0]; exit_reason = 'rr_target'
    
    xp = sp if exit_reason == 'stop' else closes[min(exit_idx, n-1)]
    pnl = (xp - ep) / ep * 100
    
    long_trades_l3.append({
        'sd': sd, 'direction': 'long', 'entry_time': sc.loc[eidx, 'jst'],
        'pnl': round(pnl, 3), 'reason': exit_reason
    })

print(f'  Long trades (L3): {len(long_trades_l3)}')

# =====================================================================
# LONG TRADES (L1 — profit_1pct, 61% WR)
# =====================================================================
print('Computing long trades (L1)...', flush=True)
long_trades_l1 = []
for sd, grp in data.groupby('session_date'):
    sc = grp.sort_values('jst_min_fe').reset_index(drop=True)
    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(asia) < 3: continue
    trigger = sc[(sc['jst_min']>=T09)&(sc['high']>asia['high'].max())]
    if len(trigger) == 0: continue
    eidx = trigger.index[0]; ep = trigger.iloc[0].open
    
    post = sc.iloc[eidx+1:].reset_index(drop=True)
    if len(post) < 2: continue
    highs = post['high'].values; lows = post['low'].values
    closes = post['close'].values; n = len(highs)
    
    exit_idx = n - 1; exit_reason = 'close'
    
    sp = ep * 0.97
    si = np.where(lows <= sp)[0]
    si = si[0] if len(si) > 0 else n
    if si < exit_idx:
        exit_idx = si; exit_reason = 'stop'
    
    tp = ep * 1.01
    hit = np.where(highs[:exit_idx+1] >= tp)[0]
    if len(hit) > 0 and hit[0] < exit_idx:
        exit_idx = hit[0]; exit_reason = 'profit_target'
    
    xp = sp if exit_reason == 'stop' else closes[min(exit_idx, n-1)]
    pnl = (xp - ep) / ep * 100
    
    long_trades_l1.append({
        'sd': sd, 'direction': 'long', 'entry_time': sc.loc[eidx, 'jst'],
        'pnl': round(pnl, 3), 'reason': exit_reason
    })

print(f'  Long trades (L1): {len(long_trades_l1)}')

# =====================================================================
# COMBINE
# =====================================================================
def combine_and_analyze(short_list, long_list, label):
    """Combine trades chronologically, check overlaps, compute stats."""
    combined = short_list + long_list
    combined.sort(key=lambda t: t['entry_time'])
    
    total = len(combined)
    pnls = np.array([t['pnl'] for t in combined])
    dirs = [t['direction'] for t in combined]
    
    wr = (pnls > 0).mean() * 100
    avg = pnls.mean()
    total_pnl = pnls.sum()
    cum = np.cumsum(pnls)
    dd = cum - np.maximum.accumulate(cum)
    max_dd = dd.min()
    
    # Per year
    years = [t['sd'].year for t in combined]
    year_stats = {}
    for y in sorted(set(years)):
        mask = np.array([y == sd.year for sd in [t['sd'] for t in combined]])
        ypnls = pnls[mask]
        year_stats[y] = {
            'trades': len(ypnls),
            'wr': (ypnls>0).mean()*100,
            'avg': ypnls.mean(),
            'total': ypnls.sum()
        }
    
    # Check overlapping sessions (same sd for both directions)
    short_sds = set(t['sd'] for t in short_list)
    long_sds = set(t['sd'] for t in long_list)
    overlap = short_sds & long_sds
    overlap_pnls = []
    for t in combined:
        if t['sd'] in overlap:
            overlap_pnls.append(t['pnl'])
    overlap_arr = np.array(overlap_pnls) if overlap_pnls else np.array([])
    
    # Short-only / Long-only contribution
    short_pnls = np.array([t['pnl'] for t in short_list])
    long_pnls = np.array([t['pnl'] for t in long_list])
    
    print(f'\n{"="*60}')
    print(f'COMBINED: Short + {label}')
    print(f'{"="*60}')
    print(f'Total trades: {total} (short: {len(short_list)}, long: {len(long_list)})')
    print(f'WR: {wr:.1f}%')
    print(f'Avg PnL: {avg:+.3f}R')
    print(f'Total PnL: {total_pnl:+.1f}R')
    print(f'Max DD: {max_dd:+.1f}R')
    print(f'Short total: {short_pnls.sum():+.1f}R ({(short_pnls>0).mean()*100:.1f}% WR)')
    print(f'Long total: {long_pnls.sum():+.1f}R ({(long_pnls>0).mean()*100:.1f}% WR)')
    print(f'Overlapping sessions (both directions): {len(overlap)}')
    if len(overlap_arr) > 0:
        print(f'  Overlap trades avg: {overlap_arr.mean():+.3f}R  total: {overlap_arr.sum():+.1f}R')
    
    print(f'\nYear-by-year:')
    all_pos = True
    for y in sorted(year_stats.keys()):
        ys = year_stats[y]
        if ys['total'] <= 0: all_pos = False
        print(f'  {y}: T={ys["trades"]:>3d}  WR={ys["wr"]:>5.1f}%  '
              f'avg={ys["avg"]:>+6.3f}R  tot={ys["total"]:>+7.1f}R')
    print(f'Every year positive: {all_pos}')
    return combined

combine_and_analyze(short_trades, long_trades_l3, 'L3 (rr_2R)')
combine_and_analyze(short_trades, long_trades_l1, 'L1 (profit_1pct)')

print(f'\nDone. {time.time()-t0:.1f}s')
