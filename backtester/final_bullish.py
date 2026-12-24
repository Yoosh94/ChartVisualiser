"""Final bullish strategy — correct timing (entry at 10:15 after EMA5_4of5 confirms)."""
import pandas as pd, numpy as np, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
t0 = __import__('time').time()

# Load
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
data['jst_hour'] = data['jst'].dt.hour
data['jst_date'] = data['jst'].dt.date
data['session_date'] = data['jst_date'].astype(object)
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)
data['jst_min_fe'] = data['jst_min'].astype(float)
for sd, grp in data.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    if roll.any(): data.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440

# 15m candles with EMA5
data['15m_key'] = data['jst'].dt.floor('15min')
c15 = data.groupby(['session_date','15m_key']).agg(
    jst=('jst','first'), close=('close','last'), open=('open','first'),
    high=('high','max'), low=('low','min'),
).reset_index()
c15['jst_min'] = c15['jst'].dt.hour * 60 + c15['jst'].dt.minute
for sd, grp in c15.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    c15.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440
c15['ema5'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=5, adjust=False).mean())

# Session arrays
session_data = {}
for sd, grp in data.groupby('session_date'):
    sc = grp.sort_values('jst_min_fe')
    session_data[sd] = {
        'jst': sc['jst_min'].values.astype(float),
        'jst_fe': sc['jst_min_fe'].values.astype(float),
        'close': sc['close'].values.astype(float),
        'high': sc['high'].values.astype(float),
        'low': sc['low'].values.astype(float),
        'open': sc['open'].values.astype(float),
    }
all_sds = sorted(session_data.keys())

RS, RD = 480, 60  # 08:00-09:00
RE = RS + RD
TARGET, STOP = 3.0, 0.5

print(f'{len(all_sds)} sessions', flush=True)

trades = []
for sd in all_sds:
    sd_data = session_data[sd]
    jst = sd_data['jst']; opn = sd_data['open']
    high = sd_data['high']; low = sd_data['low']
    close = sd_data['close']; jst_fe = sd_data['jst_fe']
    n = len(high)

    # Range
    mask = (jst >= RS) & (jst < RE)
    idxs = np.where(mask)[0]
    if len(idxs) < 3: continue
    rh = float(high[idxs].max())

    # EMA5_4of5: first 5 post-09:00 15m candles
    c15sd = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    post9 = c15sd[c15sd['jst_min_fe'] >= 540].head(5)
    if len(post9) < 5: continue
    ema_pass = (post9['close'].values > post9['ema5'].values).sum() >= 4
    if not ema_pass: continue

    # Entry at close of 5th candle = entry_time
    entry_time = float(post9['jst_min_fe'].iloc[-1])

    # Breakout must happen before entry_time
    pre_entries = jst_fe < entry_time
    brk = np.where((high > rh) & pre_entries)[0]
    if len(brk) == 0: continue

    # Enter at entry_time
    eidxs = np.where(jst_fe >= entry_time)[0]
    if len(eidxs) == 0: continue
    entry_idx = int(eidxs[0])
    if entry_idx >= n - 2: continue
    ep = float(close[entry_idx])

    # Exit
    start = entry_idx + 1
    clos = close[start:]; hgh = high[start:]; lw = low[start:]
    n_rem = len(clos); exit_i = n_rem - 1; reason = 'close'

    tp = ep * (1 + TARGET / 100)
    ti = np.where(hgh >= tp)[0]
    if len(ti) > 0 and ti[0] < exit_i:
        exit_i = ti[0]; reason = 'target'

    sl = ep * (1 - STOP / 100)
    si = np.where(lw <= sl)[0]
    if len(si) > 0 and si[0] < exit_i:
        exit_i = si[0]; reason = 'stop'

    xp = sl if reason == 'stop' else (tp if reason == 'target' else clos[min(exit_i, n_rem-1)])
    pnl = (xp - ep) / ep * 100
    r = pnl / STOP

    trades.append({'sd': sd, 'year': int(str(sd)[:4]),
                   'r': round(r, 3), 'won': r > 0, 'reason': reason})

arr = np.array([t['r'] for t in trades])
print(f'\nFINAL BULLISH STRATEGY (correct timing)')
print(f'{"="*60}')
print(f'Range: 08:00-09:00 JST')
print(f'Entry: Break above range high after 09:00, confirm at 10:15')
print(f'Filter: EMA5_4of5 (4 of 5 post-09:00 15m candles above EMA5)')
print(f'Exit: 3.0% target / 0.5% stop / session close')
print(f'Total trades: {len(trades)}')
print(f'WR: {(arr>0).mean()*100:.1f}%')
print(f'Avg R: {arr.mean():+.3f}R')
print(f'Total R: {arr.sum():+.1f}R')
print(f'Target hits: {sum(1 for t in trades if t["reason"]=="target")}' f'')
print(f'Stops: {sum(1 for t in trades if t["reason"]=="stop")}' f'')
print(f'Session close: {sum(1 for t in trades if t["reason"]=="close")}' f'')

print(f'\nYear-by-year:')
yrs = sorted(set(t['year'] for t in trades))
for yr in yrs:
    sub = [t for t in trades if t['year'] == yr]
    sarr = np.array([t['r'] for t in sub])
    print(f'  {yr}: T={len(sub):>4d} WR={(sarr>0).mean()*100:>5.1f}% tot={sarr.sum():>+8.1f}R')

print(f'\nDone. {__import__("time").time()-t0:.1f}s')
