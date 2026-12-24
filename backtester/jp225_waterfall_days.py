import pandas as pd, numpy as np
from pathlib import Path
from datetime import timedelta

DATA_DIR = Path(r"C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA")

def parse(p):
    df = pd.read_csv(p, parse_dates=['Date'])
    df.columns=['time','open','high','low','close','volume']
    df['time']=pd.to_datetime(df['time'],utc=True)
    return df

print('Loading...')
data = pd.concat([parse(DATA_DIR/f'{y}.csv') for y in range(2020,2027) if (DATA_DIR/f'{y}.csv').exists()],
                 ignore_index=True).sort_values('time').reset_index(drop=True)
data['jst_time'] = data['time'] + timedelta(hours=9)
data['jst_date'] = data['jst_time'].dt.date

print(f'Rows: {len(data):,}  Days: {data["jst_date"].nunique()}')

# Daily aggregation
daily = data.groupby('jst_date').agg(
    open=('open','first'), high=('high','max'), low=('low','min'),
    close=('close','last'), volume=('volume','sum')).reset_index()

daily['prev_close'] = daily['close'].shift(1)
daily = daily.dropna()

# Find low time - vectorized: get index of min low per day, then map to time
low_idx = data.groupby('jst_date')['low'].idxmin()
low_times = data.loc[low_idx, ['jst_date','jst_time']].set_index('jst_date')['jst_time']
daily['low_time'] = daily['jst_date'].map(low_times)
daily['low_hour'] = daily['low_time'].apply(lambda x: x.hour if pd.notna(x) else None)

# Metrics
daily['chg_pct'] = (daily['close']-daily['prev_close'])/daily['prev_close']*100
daily['open_chg'] = (daily['open']-daily['prev_close'])/daily['prev_close']*100
daily['intraday'] = (daily['close']-daily['open'])/daily['open']*100
daily['range_pct'] = (daily['high']-daily['low'])/daily['low']*100
daily['low_from_open'] = (daily['low']-daily['open'])/daily['open']*100
daily['year'] = daily['jst_date'].apply(lambda d: d.year)
daily['month'] = daily['jst_date'].apply(lambda d: d.month)

# Large red days: intraday drop from open > 1%
red = daily[(daily['intraday'] < -1.0) & (daily['open_chg'] > -5)].copy()
red = red.sort_values('jst_date', ascending=False)

print(f'\n=== LARGE RED DAYS (intraday drop < -1%) ===')
print(f'Total: {len(red)} of {len(daily)} days ({len(red)/len(daily)*100:.1f}%)')
print(f'Avg: {len(red)/7:.1f}/year')

print(f'\nBy year:')
for y in range(2020,2027):
    sub = red[red['year']==y]; tot = len(daily[daily['year']==y])
    print(f'  {y}: {len(sub)} ({len(sub)/tot*100:.1f}% of {tot})')

print(f'\nBy month:')
for m in range(1,13):
    sub = red[red['month']==m]; tot = len(daily[daily['month']==m])
    bar = '#'*(len(sub))
    print(f'  M{m:>2d}: {len(sub):>3d} ({len(sub)/tot*100:5.1f}% of {tot}) {bar}')

print(f'\nLow formation time (JST):')
for h in range(0,24):
    cnt = len(red[red['low_hour']==h])
    if cnt: print(f'  JST {h:02d}: {cnt:>3d}')

print(f'\nStats:')
print(f'  Mean drop: {red["intraday"].mean():.1f}%  Median: {red["intraday"].median():.1f}%')
print(f'  Mean range: {red["range_pct"].mean():.1f}%')
print(f'  Mean open gap: {red["open_chg"].mean():.1f}%')
print(f'  Mean low-from-open: {red["low_from_open"].mean():.1f}%')

# Crash days (intraday < -3%)
crash = daily[daily['intraday'] < -3.0]
print(f'\n=== CRASH DAYS (< -3%) ===')
print(f'Total: {len(crash)} of {len(daily)} ({len(crash)/len(daily)*100:.2f}%)')
for y in range(2020,2027):
    cnt = len(crash[crash['year']==y])
    print(f'  {y}: {cnt}')

print(f'\n{"="*90}')
print(f'  ALL {len(red)} LARGE RED DAYS (most recent first)')
print(f'{"="*90}')
print(f'{"Date":<12s} {"Open":>8s} {"High":>8s} {"Low":>8s} {"Close":>8s} {"Chg%":>7s} {"Intra":>6s} {"Range":>6s} {"LowAt":>5s} {"OpenGap":>7s}')
print(f'-'*70)
for _, r in red.iterrows():
    lt = r['low_time']; ls = f'{lt.hour:02d}:{lt.minute:02d}' if pd.notna(lt) else '?'
    print(f'{r["jst_date"]} {r["open"]:>8.0f} {r["high"]:>8.0f} {r["low"]:>8.0f} {r["close"]:>8.0f} '
          f'{r["chg_pct"]:>+6.2f}% {r["intraday"]:>+5.2f}% {r["range_pct"]:>5.2f}% {ls:>5s} {r["open_chg"]:>+6.2f}%')

print(f'\n{"="*90}')
print(f'  {len(crash)} CRASH DAYS (intraday < -3%)')
print(f'{"="*90}')
for _, r in crash.sort_values('jst_date', ascending=False).iterrows():
    lt = r['low_time']; ls = f'{lt.hour:02d}:{lt.minute:02d}' if pd.notna(lt) else '?'
    print(f'{r["jst_date"]} {r["open"]:>8.0f} {r["high"]:>8.0f} {r["low"]:>8.0f} {r["close"]:>8.0f} '
          f'{r["chg_pct"]:>+6.2f}% {r["intraday"]:>+5.2f}% {r["range_pct"]:>5.2f}% {ls:>5s} {r["open_chg"]:>+6.2f}%')
