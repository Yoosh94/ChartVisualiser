import pandas as pd, numpy as np
from pathlib import Path
from datetime import timedelta

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
dfs = []
for y in range(2020, 2021):
    p = DATA / f'{y}.csv'
    df = pd.read_csv(p, parse_dates=['Date'], nrows=200000)
    df.columns = ['time','open','high','low','close','volume']
    df['time'] = pd.to_datetime(df['time']).dt.tz_localize(None)
    dfs.append(df)
data = pd.concat(dfs, ignore_index=True).sort_values('time').reset_index(drop=True)

data['jst'] = data['time'] + timedelta(hours=9)
data['jst_date'] = data['jst'].dt.date
data['sd'] = data['jst_date'].astype(str)
data.loc[data['jst'].dt.hour < 7, 'sd'] = (data['jst_date'] - timedelta(days=1)).astype(str)

for sd_id, grp in data.groupby('sd', sort=False):
    grp = grp.sort_values('time')
    grp2 = grp[(grp['jst'].dt.hour >= 7) & (grp['jst'].dt.hour < 18)]
    if len(grp2) == 0: continue
    print(f'Session {sd_id}: {len(grp2)} bars from {grp2["time"].iloc[0]} to {grp2["time"].iloc[-1]} '
          f'(JST {grp2["jst"].iloc[0].hour}-{grp2["jst"].iloc[-1].hour})')
    if int(sd_id[5:7]) == 2 and int(sd_id[8:]) == 3:
        break  # first few sessions only
