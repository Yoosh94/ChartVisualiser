"""
Test different stop rules with EMA filters.
Key stop: sl_high = 07-09 session high (natural invalidation point).
Also test: sl_0.5pct, sl_1pct, sl_2pct vs sl_3pct baseline.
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

# Sessions with rollover
sessions_1m = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    grp['jst_min_adj'] = grp['jst_min'].astype(float)
    roll = grp['jst_min'].diff() < -500
    if roll.any(): grp['jst_min_adj'] += roll.cumsum() * 1440
    sessions_1m[sd] = grp

# 15m for EMA filter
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

# WF dates
wf = pd.read_excel(OUT / 'jp225_waterfall_analysis.xlsx', sheet_name='Waterfall Days')
wf_dates = set(pd.to_datetime(d).date() for d in wf['Date'])

T07, T09 = 420, 540

print(f'  {len(sessions_1m)} sessions, {time.time()-t0:.1f}s', flush=True)

# ───  Filters × Stops matrix ────────────────────────────────────────────────
# Filters use EMA from 09:00
ema_filters = {
    'no_filter': None,
    'ema3_3of3':  lambda r: r['pct_ema3'] is not None and r['pct_ema3'] >= 99,
    'ema4_4of4':  lambda r: r['pct_ema4'] is not None and r['pct_ema4'] >= 99,
    'ema5_5of5':  lambda r: r['pct_ema5'] is not None and r['pct_ema5'] >= 99,
}

# Stops to test
stop_rules = ['sl_high', 'sl_1pct', 'sl_2pct', 'sl_03pct', 'sl_05pct', 'sl_3pct']

stop_map = {'sl_03pct': 1.003, 'sl_05pct': 1.005, 'sl_1pct': 1.01, 'sl_2pct': 1.02, 'sl_3pct': 1.03}

# Exit: time_06 (session close)
EXIT_TARGET = 1800  # 06:00 JST next day in adjusted minutes

all_trades = []
count = 0

for sd in sorted(sessions_1m.keys()):
    sc = sessions_1m[sd]
    is_wf = sd in wf_dates
    
    # ── 07-09 candle (for stop level) ──
    early = sc[(sc['jst_min'] >= T07) & (sc['jst_min'] < T09)]
    if len(early) == 0: continue
    early_high = early['high'].max()
    early_low = early['low'].min()
    
    # ── Entry: break_2h_low ──
    trigger = sc[(sc['jst_min'] >= T09) & (sc['low'] < early_low)]
    if len(trigger) == 0: continue
    eidx = trigger.index[0]
    ep = sc.loc[eidx, 'close']
    ejst = sc.loc[eidx, 'jst']
    
    # ── EMA filter from 09:00 ──
    c15s = c15[c15['session_date'] == sd].sort_values('jst').reset_index(drop=True)
    c15_from9 = c15s[c15s['jst_min_adj'] >= 9*60].head(5)
    
    pct_ema3 = c15_from9.head(3)['close_below_ema'].mean() * 100 if len(c15_from9) >= 3 else None
    pct_ema4 = c15_from9.head(4)['close_below_ema'].mean() * 100 if len(c15_from9) >= 4 else None
    pct_ema5 = c15_from9.head(5)['close_below_ema'].mean() * 100 if len(c15_from9) >= 5 else None
    
    row_ema = {'pct_ema3': pct_ema3, 'pct_ema4': pct_ema4, 'pct_ema5': pct_ema5}
    
    # Post-entry candles
    post = sc.iloc[eidx+1:]
    if len(post) == 0: continue
    highs = post['high'].values
    lows = post['low'].values
    closes = post['close'].values
    jma = post['jst_min_adj'].values
    n = len(post)
    cum_low = np.minimum.accumulate(lows)
    cum_high = np.maximum.accumulate(highs)
    exit_hit = np.where(jma >= EXIT_TARGET)[0]
    
    for fname, ffunc in ema_filters.items():
        if ffunc is not None and not ffunc(row_ema): continue
        
        for srule in stop_rules:
            # Stop price
            if srule == 'sl_high':
                stop_price = early_high * 1.001  # tiny buffer
            elif srule in stop_map:
                stop_price = ep * stop_map[srule]
            else:
                stop_price = None
            
            # Find exit
            if stop_price is not None:
                stop_hit = np.where(highs >= stop_price)[0]
            else:
                stop_hit = np.array([])
            
            if len(stop_hit) > 0 and (len(exit_hit) == 0 or stop_hit[0] < exit_hit[0]):
                xidx = stop_hit[0]
                xp = stop_price
                reason = 'stop'
            elif len(exit_hit) > 0:
                xidx = exit_hit[0]
                xp = lows[xidx]
                reason = 'time_06'
            else:
                xidx = n - 1
                xp = closes[-1]
                reason = 'close'
            
            pnl = (ep - xp) / ep * 100
            xtime = post.iloc[xidx]['jst']
            dur = (xtime - ejst).total_seconds() / 3600
            
            all_trades.append({
                'sd': sd, 'filter': fname, 'stop': srule, 'is_wf': is_wf,
                'pnl': round(pnl, 2), 'reason': reason, 'dur': round(dur, 1),
            })
    
    count += 1
    if count % 300 == 0: print(f'  {count} sessions...', flush=True)

print(f'\nTotal: {len(all_trades)} trades in {time.time()-t0:.1f}s', flush=True)

df = pd.DataFrame(all_trades)
df.to_csv(OUT / 'jp225_stop_tests.csv', index=False)

# Aggregate
agg = df.groupby(['filter','stop']).agg(
    trades=('pnl','count'),
    wr=('pnl', lambda x: round((x>0).sum()/len(x)*100, 1)),
    avg=('pnl','mean'),
    tot=('pnl','sum'),
    wf_trades=('is_wf','sum'),
    wf_wr=('pnl', lambda x: round((x[x.index.isin(df[df['is_wf']==True].index)]>0).sum()/max((x.index.isin(df[df['is_wf']==True].index)).sum(),1)*100, 1)),
).reset_index()

# Compute non-WF separately
nwf_agg = df[df['is_wf']==False].groupby(['filter','stop']).agg(
    nwf_trades=('pnl','count'),
    nwf_wr=('pnl', lambda x: round((x>0).sum()/len(x)*100, 1)),
    nwf_avg=('pnl','mean'),
    nwf_tot=('pnl','sum'),
).reset_index()

agg = agg.merge(nwf_agg, on=['filter','stop'], how='left')
agg['avg'] = agg['avg'].round(2)
agg['tot'] = agg['tot'].round(1)
agg['nwf_avg'] = agg['nwf_avg'].round(2)
agg['nwf_tot'] = agg['nwf_tot'].round(1)

print('\n' + '='*130)
print('STOP × FILTER MATRIX')
print(f'{"Filter":<15s} {"Stop":<12s} {"Trades":>6s} {"WR":>6s} {"Avg%":>7s} {"Tot%":>8s} '
      f'{"WF_t":>4s} {"WF_WR":>6s} {"nWF_t":>5s} {"nWF_WR":>6s} {"nWF_avg":>7s} {"nWF_tot":>8s}')
print('-'*130)
for _, r in agg.sort_values('tot', ascending=False).iterrows():
    nwf_t = int(r['nwf_trades']) if 'nwf_trades' in r else 0
    print(f'{r["filter"]:<15s} {r["stop"]:<12s} {r["trades"]:>6d} {r["wr"]:>5.1f}% {r["avg"]:>6.2f}% {r["tot"]:>7.1f}% '
          f'{int(r["wf_trades"]):>4d} {r["wf_wr"]:>5.1f}% '
          f'{nwf_t:>5d} {r["nwf_wr"]:>5.1f}% {r["nwf_avg"]:>6.2f}% {r["nwf_tot"]:>7.1f}%')

# Best by total PnL
print('\n' + '='*130)
print('TOP 10 BY TOTAL PNL')
print('='*130)
top = agg.sort_values('tot', ascending=False).head(10)
for _, r in top.iterrows():
    print(f'  {r["filter"]:<12s} / {r["stop"]:<12s}: {r["trades"]:>4d} t  WR={r["wr"]:>5.1f}%  '
          f'avg={r["avg"]:>+6.2f}%  tot={r["tot"]:>+7.1f}%  nWF_avg={r["nwf_avg"]:>+6.2f}%')

print(f'\nDone. {time.time()-t0:.1f}s', flush=True)
