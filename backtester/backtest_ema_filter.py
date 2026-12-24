"""
Backtest: filter ">=70% of 15m candles close below EMA10 after break"
Then: trade break_2h_low / time_06 / sl_3pct
"""

import pandas as pd, numpy as np, time
from pathlib import Path
from datetime import timedelta
import sys; sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
t0 = time.time()

print('Loading...', flush=True)
dfs = []
for y in range(2020, 2027):
    p = DATA / f'{y}.csv'
    if p.exists():
        d = pd.read_csv(p, parse_dates=['Date'])
        d.columns = ['time','open','high','low','close','volume']
        d['time'] = pd.to_datetime(d['time'], utc=True)
        dfs.append(d)
data = pd.concat(dfs, ignore_index=True).sort_values('time').reset_index(drop=True)
data['jst'] = data['time'] + timedelta(hours=9)
data['jst_hour'] = data['jst'].dt.hour
data['jst_min'] = data['jst'].dt.hour*60 + data['jst'].dt.minute
data['jst_date'] = data['jst'].dt.date
data['session_date'] = data['jst_date']
data.loc[data['jst_hour']<7, 'session_date'] = data['jst_date'] - timedelta(days=1)

# Sessions 1m with rollover
sessions_1m = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    grp['jst_min_adj'] = grp['jst_min'].astype(float)
    roll = grp['jst_min'].diff() < -500
    if roll.any(): grp['jst_min_adj'] += roll.cumsum() * 1440
    sessions_1m[sd] = grp

print(f'  {len(sessions_1m)} sessions, {time.time()-t0:.1f}s', flush=True)

# Build 15m data
data['time_15m'] = data['time'].dt.floor('15min')
c15 = data.groupby('time_15m').agg(
    open=('open','first'), high=('high','max'), low=('low','min'),
    close=('close','last'), volume=('volume','sum')
).reset_index().sort_values('time_15m').reset_index(drop=True)
c15['ema10'] = c15['close'].ewm(span=10, adjust=False).mean()
c15['close_below_ema'] = c15['close'] < c15['ema10']
c15['jst'] = c15['time_15m'] + timedelta(hours=9)
c15['jst_hour'] = c15['jst'].dt.hour
c15['jst_min'] = c15['jst'].dt.hour*60 + c15['jst'].dt.minute
c15['jst_date'] = c15['jst'].dt.date
c15['session_date'] = c15['jst_date']
c15.loc[c15['jst_hour']<7, 'session_date'] = c15['jst_date'] - timedelta(days=1)
c15['jst_min_adj'] = c15['jst_min'].astype(float)
for sd, grp in c15.groupby('session_date'):
    roll = grp['jst_min'].diff() < -500
    if roll.any(): c15.loc[grp.index, 'jst_min_adj'] = grp['jst_min_adj'] + roll.cumsum() * 1440

# Load WF dates
wf = pd.read_excel(OUT / 'jp225_waterfall_analysis.xlsx', sheet_name='Waterfall Days')
wf_dates = set(pd.to_datetime(d).date() for d in wf['Date'])

T07, T09 = 420, 540

# Filters to test
filters = {
    'no_filter': None,
    'ema3_2of3': lambda r: r['pct_below_ema3'] is not None and r['pct_below_ema3'] > 50,
    'ema3_3of3': lambda r: r['pct_below_ema3'] is not None and r['pct_below_ema3'] >= 99,
    'ema4_3of4': lambda r: r['pct_below_ema4'] is not None and r['pct_below_ema4'] > 66,
    'ema4_4of4': lambda r: r['pct_below_ema4'] is not None and r['pct_below_ema4'] >= 99,
    'ema5_4of5': lambda r: r['pct_below_ema5'] is not None and r['pct_below_ema5'] > 75,
    'ema5_5of5': lambda r: r['pct_below_ema5'] is not None and r['pct_below_ema5'] >= 99,
}

all_trades = []
count = 0

for sd in sorted(sessions_1m.keys()):
    sc = sessions_1m[sd]
    is_wf = sd in wf_dates
    
    # ── Entry: break_2h_low ──
    early = sc[(sc['jst_min'] >= T07) & (sc['jst_min'] < T09)]
    if len(early) == 0: continue
    support = early['low'].min()
    trigger = sc[(sc['jst_min'] >= T09) & (sc['low'] < support)]
    if len(trigger) == 0: continue
    eidx = trigger.index[0]
    ep = sc.loc[eidx, 'close']
    ejst = sc.loc[eidx, 'jst']
    
    # ── 15m EMA check — first N candles from 09:00 JST onwards (Tokyo open) ──
    c15s = c15[c15['session_date'] == sd].sort_values('jst').reset_index(drop=True)
    c15_from9 = c15s[c15s['jst_min_adj'] >= 9*60].head(5)
    
    # Compute % below EMA for first N candles FROM 09:00
    pct_below_ema3 = c15_from9.head(3)['close_below_ema'].mean() * 100 if len(c15_from9) >= 3 else None
    pct_below_ema4 = c15_from9.head(4)['close_below_ema'].mean() * 100 if len(c15_from9) >= 4 else None
    pct_below_ema5 = c15_from9.head(5)['close_below_ema'].mean() * 100 if len(c15_from9) >= 5 else None
    
    row_info = {
        'sd': sd, 'is_wf': is_wf,
        'ep': round(ep, 1), 'ejst': ejst,
        'pct_below_ema3': pct_below_ema3, 'pct_below_ema4': pct_below_ema4,
        'pct_below_ema5': pct_below_ema5,
    }
    
    # For each filter, run exit logic
    for fname, ffunc in filters.items():
        if ffunc is not None and not ffunc(row_info): continue
        
        # Exit: time_06 or sl_3pct
        post = sc.iloc[eidx+1:]
        if len(post) == 0: continue
        highs = post['high'].values
        lows = post['low'].values
        closes = post['close'].values
        jma = post['jst_min_adj'].values
        n = len(post)
        cum_low = np.minimum.accumulate(lows)
        cum_high = np.maximum.accumulate(highs)
        
        stop_price = ep * 1.03
        stop_hit = np.where(highs >= stop_price)[0]
        exit_target = np.where(jma >= 1800)[0]
        
        if len(stop_hit) > 0:
            xidx = stop_hit[0]
            xp = stop_price
            reason = 'stop'
        elif len(exit_target) > 0:
            xidx = exit_target[0]
            xp = lows[xidx]
            reason = 'time_06'
        else:
            xidx = n - 1
            xp = closes[-1]
            reason = 'close'
        
        pnl = (ep - xp) / ep * 100
        mfe = (ep - cum_low[xidx]) / ep * 100
        mae = (cum_high[xidx] - ep) / ep * 100
        xtime = post.iloc[xidx]['jst']
        dur = (xtime - ejst).total_seconds() / 3600
        
        all_trades.append({
            'sd': sd, 'filter': fname, 'is_wf': is_wf,
            'pnl': round(pnl, 2), 'mfe': round(mfe, 2), 'mae': round(mae, 2),
            'reason': reason, 'dur': round(dur, 1),
            'pct_ema3': pct_below_ema3, 'pct_ema4': pct_below_ema4, 'pct_ema5': pct_below_ema5,
        })
    
    count += 1
    if count % 300 == 0: print(f'  {count} sessions...', flush=True)

print(f'\nTotal trades: {len(all_trades)} in {time.time()-t0:.1f}s', flush=True)

df = pd.DataFrame(all_trades)

for fname in filters.keys():
    sub = df[df['filter']==fname]
    if len(sub) < 5: continue
    wr = (sub['pnl']>0).mean()*100
    avg = sub['pnl'].mean()
    tot = sub['pnl'].sum()
    wf_pct = sub['is_wf'].mean()*100
    
    wf_sub = sub[sub['is_wf']==True]
    nwf_sub = sub[sub['is_wf']==False]
    
    print(f'\n{fname}:')
    print(f'  All:    {len(sub):>4d} t  WR={wr:>5.1f}%  avg={avg:>+6.2f}%  tot={tot:>+7.1f}%  WF%={wf_pct:.0f}%')
    if len(wf_sub) > 0:
        wf_wr = (wf_sub['pnl']>0).mean()*100
        wf_avg = wf_sub['pnl'].mean()
        print(f'  WF:     {len(wf_sub):>4d} t  WR={wf_wr:>5.1f}%  avg={wf_avg:>+6.2f}%')
    if len(nwf_sub) > 0:
        nwf_wr = (nwf_sub['pnl']>0).mean()*100
        nwf_avg = nwf_sub['pnl'].mean()
        print(f'  nonWF:  {len(nwf_sub):>4d} t  WR={nwf_wr:>5.1f}%  avg={nwf_avg:>+6.2f}%')

# Save
df.to_csv(OUT / 'jp225_backtest_ema_filtered.csv', index=False)
print(f'\nDone. {time.time()-t0:.1f}s', flush=True)
