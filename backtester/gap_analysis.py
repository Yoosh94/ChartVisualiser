"""
Session gap analysis: prev session close (06:00 JST) → current session open (07:00 JST).
Is the gap predictive of waterfall days?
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

# Per session: first open, last close
sessions = data.groupby('session_date').agg(
    open=('open','first'),
    close=('close','last'),
    open_jst=('jst','first'),
    close_jst=('jst','last'),
    n_candles=('close','count'),
).reset_index().sort_values('session_date').reset_index(drop=True)

# Gap = current session open / prev session close - 1
sessions['prev_close'] = sessions['close'].shift(1)
sessions['gap_pct'] = (sessions['open'] - sessions['prev_close']) / sessions['prev_close'] * 100

# WF dates
wf = pd.read_excel(OUT / 'jp225_waterfall_analysis.xlsx', sheet_name='Waterfall Days')
wf_dates = set(pd.to_datetime(d).date() for d in wf['Date'])
sessions['is_wf'] = sessions['session_date'].isin(wf_dates)

# Show first/last times
print(f'Total sessions: {len(sessions)}', flush=True)
print(f'Open JST range: {sessions["open_jst"].min()} to {sessions["open_jst"].max()}')
print(f'Close JST range: {sessions["close_jst"].min()} to {sessions["close_jst"].max()}')
print()

# Show gap distribution
wf_s = sessions[sessions['is_wf']==True]
nwf_s = sessions[sessions['is_wf']==False]

for label, grp in [('WF', wf_s), ('non-WF', nwf_s), ('All', sessions)]:
    gaps = grp['gap_pct'].dropna()
    print(f'{label}: gap mean={gaps.mean():+.3f}% median={gaps.median():+.3f}% '
          f'std={gaps.std():.3f}% 25th={gaps.quantile(0.25):+.3f}% 75th={gaps.quantile(0.75):+.3f}%')

# Gap buckets
print()
print('GAP DISTRIBUTION:')
for lo, hi, lbl in [(-999, -2, '< -2%'), (-2, -1, '-2% to -1%'), (-1, -0.3, '-1% to -0.3%'),
                     (-0.3, 0.3, '-0.3% to +0.3%'), (0.3, 1, '+0.3% to +1%'), 
                     (1, 2, '+1% to +2%'), (2, 999, '> +2%')]:
    cnt_all = ((sessions['gap_pct'] >= lo) & (sessions['gap_pct'] < hi)).sum()
    cnt_wf = ((wf_s['gap_pct'] >= lo) & (wf_s['gap_pct'] < hi)).sum() if len(wf_s) > 0 else 0
    cnt_nwf = cnt_all - cnt_wf
    wf_pct = cnt_wf / cnt_all * 100 if cnt_all > 0 else 0
    bar = '#' * int(wf_pct / 5)
    print(f'  {lbl:<20s} {cnt_all:>4d} sessions ({wf_pct:>4.0f}% WF) {bar}')

# Test gap as a filter
print()
print('GAP AS FILTER (on break_2h_low sessions only):')
chars = pd.read_csv(OUT / 'jp225_wf_characteristics.csv')
chars['sd_date'] = pd.to_datetime(chars['sd']).dt.date
sessions['sd_date'] = sessions['session_date']
# Drop old bad gap column from chars, merge correct one
chars = chars.drop(columns=['gap_pct'], errors='ignore')
merged = chars.merge(sessions[['sd_date','gap_pct']], on='sd_date', how='left')
wf_m = merged[merged['is_wf']==True]
nwf_m = merged[merged['is_wf']==False]

for threshold, direction in [
    (-0.3, 'gap < -0.3%'), (-0.5, 'gap < -0.5%'), (-1.0, 'gap < -1.0%'),
    (0.3, 'gap > +0.3%'), (0.5, 'gap > +0.5%'), (1.0, 'gap > +1.0%'),
    (None, 'no filter'),
]:
    if threshold is not None:
        if '<' in direction:
            sub = merged[merged['gap_pct'] < threshold]
        else:
            sub = merged[merged['gap_pct'] > threshold]
    else:
        sub = merged
    
    if len(sub) < 5: continue
    wf_sub = sub[sub['is_wf']==True]
    nwf_sub = sub[sub['is_wf']==False]
    recall = len(wf_sub) / len(wf_m) * 100
    fpr = len(nwf_sub) / len(nwf_m) * 100
    prec = len(wf_sub) / len(sub) * 100
    print(f'  {direction:<20s} {len(sub):>4d} t  R={recall:>5.1f}%  FPR={fpr:>5.1f}%  P={prec:>5.1f}%')

# Combined: gap + EMA for max precision
print()
print('COMBINED: gap + EMA filter:')
# gap < -threshold (gaps down)
for gap_thresh in [0.3, 0.5, 1.0]:
    for ema_thresh in [50, 60, 70]:
        sub = merged[(merged['gap_pct'] < -gap_thresh) & (merged['pct_15m_below_ema10'] > ema_thresh)]
        if len(sub) < 3: continue
        wf_sub = sub[sub['is_wf']==True]
        recall = len(wf_sub) / len(wf_m) * 100
        prec = len(wf_sub) / len(sub) * 100
        print(f'  gap < -{gap_thresh:.1f}% AND EMA > {ema_thresh}%:  {len(sub):>4d} t  R={recall:>5.1f}%  P={prec:>5.1f}%')

# gap > +threshold (gaps up)
for gap_thresh in [0.3, 0.5, 1.0]:
    for ema_thresh in [50, 60, 70]:
        sub = merged[(merged['gap_pct'] > gap_thresh) & (merged['pct_15m_below_ema10'] > ema_thresh)]
        if len(sub) < 3: continue
        wf_sub = sub[sub['is_wf']==True]
        recall = len(wf_sub) / len(wf_m) * 100
        prec = len(wf_sub) / len(sub) * 100
        print(f'  gap > +{gap_thresh:.1f}% AND EMA > {ema_thresh}%:  {len(sub):>4d} t  R={recall:>5.1f}%  P={prec:>5.1f}%')

print(f'\nDone. {time.time()-t0:.1f}s', flush=True)
