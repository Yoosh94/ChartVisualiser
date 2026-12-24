"""
Check: "each 15m candle closes below 10EMA" as discriminator
"""
import pandas as pd, numpy as np
from pathlib import Path
from datetime import timedelta

OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')

# Load characteristics
df = pd.read_csv(OUT / 'jp225_wf_characteristics.csv')
wf = df[df['is_wf']==True]
nwf = df[df['is_wf']==False]

print('HYPOTHESIS: each 15m candle CLOSES below 10 EMA after break')
print()

for label, grp in [('WF days', wf), ('non-WF', nwf), ('All', df)]:
    all_below = (grp['pct_15m_below_ema10'] >= 100).sum() if 'pct_15m_below_ema10' in grp.columns else 0
    print(f'  {label}: {all_below}/{len(grp)} = {all_below/len(grp)*100:.0f}% have ALL post-break closes below EMA10')

print()
print('Better question: how many of the post-break candles close below EMA10?')
print(f'  WF days:  avg {wf["pct_15m_below_ema10"].mean():.0f}% of candles close below EMA10')
print(f'  non-WF:   avg {nwf["pct_15m_below_ema10"].mean():.0f}% of candles close below EMA10')

print()
print('But "all below" = 100% is too strict (never happens).')
print('What threshold works?')
for thresh in [100, 90, 80, 70, 60, 50]:
    wf_p = (wf['pct_15m_below_ema10'] >= thresh).mean() * 100
    nwf_p = (nwf['pct_15m_below_ema10'] >= thresh).mean() * 100
    print(f'  >= {thresh:>3d}% of candles below EMA10:  WF={wf_p:.0f}%  nonWF={nwf_p:.0f}%  ratio={wf_p/max(nwf_p,1):.1f}x')

# Now build fresh 15m data with per-candle close/EMA check for first 4 candles
print()
print('Loading 1-min data for 15m reconstruction...')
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

# 15m candles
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

# For each session, check first 4 15m candles
# df['sd'] is string from CSV, c15['session_date'] is date
wf_dates_set = set(pd.to_datetime(wf['sd']).date if 'sd' in wf.columns else set())
# Actually use the is_wf column
df['sd_date'] = pd.to_datetime(df['sd']).dt.date
wf_sd_dates = set(df[df['is_wf']==True]['sd_date'].unique())
sessions_with_break = sorted(df['sd_date'].unique())
results = []
for sd_date in sessions_with_break:
    is_wf = sd_date in wf_sd_dates
    c15s = c15[c15['session_date'] == sd_date].sort_values('jst').reset_index(drop=True)
    if len(c15s) < 4: continue
    first4 = c15s.head(4)
    below4 = first4['close_below_ema'].tolist()
    n_below = sum(below4)
    results.append({'sd': sd, 'is_wf': is_wf, 'n_below_first4': n_below, 'pat4': str(below4)})

if len(results) == 0:
    print('No results for first-4 analysis (column name mismatch)')
    import sys; sys.exit(0)
r = pd.DataFrame(results)
wf_r = r[r['is_wf']==True]
nwf_r = r[r['is_wf']==False]

print(f'\nFirst 4 session candles (15m): {len(r)} sessions, {len(wf_r)} WF')
print('Number of first-4 candles closing below EMA10:')
for n in range(5):
    wf_p = (wf_r['n_below_first4']==n).mean()*100
    nwf_p = (nwf_r['n_below_first4']==n).mean()*100
    print(f'  {n}/4 below EMA10:  WF={wf_p:.0f}%  nonWF={nwf_p:.0f}%  diff={wf_p-nwf_p:.0f}pp')

print()
print('Pattern of which candles (T=below EMA, F=above EMA):')
for pat, grp in r.groupby('pat4'):
    wf_pct = grp['is_wf'].mean()*100
    print(f'  {pat:<25s} {len(grp):>4d} sessions ({wf_pct:.0f}% WF)')
