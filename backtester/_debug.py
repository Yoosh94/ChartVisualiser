"""Quick debug — check data loading."""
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
        print(f'{y}: {len(df)} rows')
data = pd.concat(dfs, ignore_index=True).sort_values('time').reset_index(drop=True)
data['jst'] = data['time'] + timedelta(hours=9)
data['jst_min'] = data['jst'].dt.hour * 60 + data['jst'].dt.minute
data['jst_date'] = data['jst'].dt.date
data['sd'] = data['jst_date'].astype(object)
data.loc[data['jst'].dt.hour < 7, 'sd'] = data['jst_date'] - timedelta(days=1)
print(f'Total: {len(data)} rows, sd count: {data["sd"].nunique()}')
s7_9 = data[(data['jst_min']>=420) & (data['jst_min']<540)]
print(f'Short range 7-9: {len(s7_9)} rows, {s7_9["sd"].nunique()} sessions')
print('Done')
