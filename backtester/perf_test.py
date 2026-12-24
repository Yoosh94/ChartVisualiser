import pandas as pd, time
from pathlib import Path
from datetime import timedelta
from itertools import product

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')

dfs = []
for y in range(2020, 2021):
    p = DATA / f'{y}.csv'
    df = pd.read_csv(p, parse_dates=['Date'])
    df.columns = ['time','open','high','low','close','volume']
    df['time'] = pd.to_datetime(df['time'], utc=True)
    dfs.append(df)
data = pd.concat(dfs, ignore_index=True).sort_values('time').reset_index(drop=True)
data['jst'] = data['time'] + timedelta(hours=9)
data['jst_min'] = data['jst'].dt.hour * 60 + data['jst'].dt.minute

# One day
day = data[data['jst'].dt.date == pd.Timestamp('2020-01-06').date()]
print('Candles for 2020-01-06:', len(day))
print('  time range:', day['jst'].min(), 'to', day['jst'].max())
print('  price range:', day['low'].min(), '-', day['high'].max())

T07, T09, T10, T12, T15 = 420, 540, 600, 720, 900

# Get entry
early = day[(day['jst_min'] >= T07) & (day['jst_min'] < T09)]
print('  07-09 candles:', len(early))
s = early['low'].min()
trig = day[(day['jst_min'] >= T09) & (day['low'] < s)]
print('  break_2h_low triggers:', len(trig))
if len(trig) > 0:
    eidx = trig.index[0]
    eprice = day.loc[eidx, 'close']
    print('  entry at idx', eidx, 'price', eprice, 'time', day.loc[eidx, 'jst'])

# Run exits - test timing
t0 = time.time()
entry_rules = ['break_2h_low','break_3h_low','break_5h_low','entry_at_12','entry_at_15']
exit_rules  = ['time_21','time_00','time_03','time_06','trail_03','trail_05','trail_10']
sl_rules    = ['sl_1pct','sl_2pct','sl_3pct','sl_high']

# Pre-compute entries
entries = {}
# break_2h_low
early = day[(day['jst_min'] >= T07) & (day['jst_min'] < T09)]
if len(early) > 0:
    s = early['low'].min()
    trig = day[(day['jst_min'] >= T09) & (day['low'] < s)]
    if len(trig) > 0: entries['break_2h_low'] = (trig.index[0], day.loc[trig.index[0], 'close'])
# break_3h_low
early = day[(day['jst_min'] >= T07) & (day['jst_min'] < T10)]
if len(early) > 0:
    s = early['low'].min()
    trig = day[(day['jst_min'] >= T10) & (day['low'] < s)]
    if len(trig) > 0: entries['break_3h_low'] = (trig.index[0], day.loc[trig.index[0], 'close'])
# break_5h_low
early = day[(day['jst_min'] >= T07) & (day['jst_min'] < T12)]
if len(early) > 0:
    s = early['low'].min()
    trig = day[(day['jst_min'] >= T12) & (day['low'] < s)]
    if len(trig) > 0: entries['break_5h_low'] = (trig.index[0], day.loc[trig.index[0], 'close'])
# entry_at_12
e12 = day[day['jst_min'] >= T12]
if len(e12) > 0: entries['entry_at_12'] = (e12.index[0], day.loc[e12.index[0], 'close'])
# entry_at_15
e15 = day[day['jst_min'] >= T15]
if len(e15) > 0: entries['entry_at_15'] = (e15.index[0], day.loc[e15.index[0], 'close'])

print('  entries found:', list(entries.keys()))

# Run all combos
count = 0
lines = []
for er, xr, sr in product(entry_rules, exit_rules, sl_rules):
    ei = entries.get(er)
    if ei is None: continue
    eidx, eprice = ei
    candles = day.iloc[eidx+1:]
    ep = eprice
    lo = ep; hi = ep
    stop = None
    if sr == 'sl_1pct': stop = ep * 1.01
    elif sr == 'sl_2pct': stop = ep * 1.02
    elif sr == 'sl_3pct': stop = ep * 1.03
    elif sr == 'sl_high': stop = day.loc[:eidx, 'high'].max() * 1.001
    exit_min = {'time_21':1260,'time_00':1440,'time_03':1620,'time_06':1800}.get(xr)
    trail_pct = {'trail_03':0.3,'trail_05':0.5,'trail_10':1.0}.get(xr)
    midnight = day.loc[eidx, 'jst'].replace(hour=0,minute=0,second=0)
    found = False
    for idx in candles.index:
        r = day.loc[idx]
        lo = min(lo, r['low']); hi = max(hi, r['high'])
        if stop and r['high'] >= stop:
            found = True; break
        if exit_min is not None:
            mins = (r['jst'] - midnight).total_seconds() / 60
            if mins >= exit_min:
                found = True; break
        if trail_pct is not None:
            if (r['high'] - lo) / lo * 100 >= trail_pct:
                found = True; break
    count += 1

print('  combos run:', count, 'in', round(time.time()-t0, 3), 's')
