"""Check data structure for daily candle logic."""
import pandas as pd, numpy as np
from pathlib import Path
from datetime import timedelta
DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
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

# Build daily candles (session = 07:00 to 06:59 JST next day)
daily = data.groupby('sd').agg(
    open=('open','first'), high=('high','max'), low=('low','min'),
    close=('close','last'), candles=('close','count'),
    first_t=('time','min'),
).reset_index()
daily['pct'] = (daily['close'] - daily['open']) / daily['open'] * 100
daily['bullish'] = daily['close'] > daily['open']

print(f'Daily candles: {len(daily)}')
print(daily.tail(5).to_string())
print()
print(f'Weekly groups: {data["sd"].nunique()}')
# Show a 3-min example for one session
sd = daily['sd'].iloc[-2]
sub = data[data['sd'] == sd].sort_values('jst_min')
sub3 = sub.set_index('time').resample('3min').agg(
    open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')
).dropna().reset_index()
print(f'\nSession {sd}: {len(sub3)} 3-min candles')
print(sub3.head(8).to_string())
print('...')
print(sub3.tail(3).to_string())
