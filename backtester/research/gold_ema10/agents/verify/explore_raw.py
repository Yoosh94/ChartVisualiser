"""Quick look at the raw Dukascopy 1m CSVs: duplicates, ordering, gaps, bars in the daily break, weekend bars."""
import pandas as pd, numpy as np
RAW = r"C:\personalDev\ChartVisualiser\backtester\public\data\GOLD_DUKA"
frames = []
for y in range(2020, 2027):
    df = pd.read_csv(f"{RAW}\{y}.csv")
    df['Date'] = pd.to_datetime(df['Date'], utc=True)
    df['year_file'] = y
    frames.append(df)
    print(y, len(df), df['Date'].iloc[0], df['Date'].iloc[-1], 'dups', df['Date'].duplicated().sum(),
          'monotonic', df['Date'].is_monotonic_increasing, 'sec!=0', (df['Date'].dt.second != 0).sum())
d = pd.concat(frames, ignore_index=True)
print('total', len(d), 'cross-file dups', d['Date'].duplicated().sum(), 'monotonic', d['Date'].is_monotonic_increasing)
ny = d['Date'].dt.tz_convert('America/New_York')
ldn = d['Date'].dt.tz_convert('Europe/London')
nymin = ny.dt.hour * 60 + ny.dt.minute
print('bars with NY time in [17:00,18:00):', ((nymin >= 1020) & (nymin < 1080)).sum())
print(d.loc[(nymin >= 1020) & (nymin < 1080), 'Date'].head(20).tolist())
print('NY dow counts:', ny.dt.dayofweek.value_counts().sort_index().to_dict())
sat = ny.dt.dayofweek == 5
print('Saturday-NY bars:', sat.sum(), d.loc[sat, 'Date'].head(10).tolist())
fri_late = (ny.dt.dayofweek == 4) & (nymin >= 1020)
print('Friday >=17:00 NY bars:', fri_late.sum(), d.loc[fri_late, 'Date'].head(10).tolist())
sun_early = (ny.dt.dayofweek == 6) & (nymin < 1080)
print('Sunday <18:00 NY bars:', sun_early.sum(), d.loc[sun_early, 'Date'].head(10).tolist())
# o/h/l/c consistency
bad = (d.High < d[['Open','Close']].max(axis=1)) | (d.Low > d[['Open','Close']].min(axis=1)) | (d.High < d.Low)
print('OHLC inconsistent rows:', bad.sum())
print('zero-range rows:', (d.High == d.Low).sum())
# gaps within the session
dt = d['Date'].diff().dt.total_seconds().fillna(60)
print('gap distribution (minutes) >1:', (dt/60).loc[dt > 60].value_counts().head(15).to_dict())
