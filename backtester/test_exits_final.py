"""Test exits for EMA5_4of5 filtered long entries with correct timing."""
import pandas as pd, numpy as np, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')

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
data['jst_hour'] = data['jst'].dt.hour
data['jst_date'] = data['jst'].dt.date
data['session_date'] = data['jst_date'].astype(object)
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)
data['jst_min_fe'] = data['jst_min'].astype(float)
for sd, grp in data.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    if roll.any(): data.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440

data['15m_key'] = data['jst'].dt.floor('15min')
c15 = data.groupby(['session_date','15m_key']).agg(
    jst=('jst','first'), close=('close','last'),
    open=('open','first'), high=('high','max'), low=('low','min'),
).reset_index()
c15['jst_min'] = c15['jst'].dt.hour * 60 + c15['jst'].dt.minute
for sd, grp in c15.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    c15.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440
c15['ema5'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=5, adjust=False).mean())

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
RS, RD = 480, 60

# Build entries (EMA5_4of5 filter, entry at 10:15)
entries = []
for sd in all_sds:
    sd_data = session_data[sd]
    jst_m = sd_data['jst']; high = sd_data['high']; n = len(high)
    mask = (jst_m >= RS) & (jst_m < RS + RD)
    idxs = np.where(mask)[0]
    if len(idxs) < 3: continue
    rh = float(high[idxs].max())

    c15sd = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    post9 = c15sd[c15sd['jst_min_fe'] >= 540].head(5)
    if len(post9) < 5: continue
    if (post9['close'].values > post9['ema5'].values).sum() < 4: continue

    entry_time = float(post9['jst_min_fe'].iloc[-1])
    pre_b = sd_data['jst_fe'] < entry_time
    if len(np.where((high > rh) & pre_b)[0]) == 0: continue

    eidxs = np.where(sd_data['jst_fe'] >= entry_time)[0]
    if len(eidxs) == 0: continue
    entry_idx = int(eidxs[0])
    if entry_idx >= n - 2: continue
    ep = float(sd_data['close'][entry_idx])
    entries.append((sd, ep, entry_idx + 1))

print(f'{len(entries)} entries', flush=True)

# Test exits: (profit%, stop%)
exits = [(1.0, 0.5), (1.5, 0.5), (2.0, 0.5), (3.0, 0.5),
         (1.0, 1.0), (1.5, 1.0), (2.0, 1.0), (3.0, 1.0),
         (2.0, 2.0), (3.0, 3.0), (None, 0.5), (None, 1.0), (None, 3.0)]

for profit_pct, stop_pct in exits:
    total_r, wins, ct = 0.0, 0, 0
    for sd, ep, start in entries:
        sd_data = session_data[sd]
        n_tot = len(sd_data['close'])
        if start >= n_tot - 1: continue
        clos = sd_data['close'][start:]; hgh = sd_data['high'][start:]
        lw = sd_data['low'][start:]; n = len(clos)
        exit_i = n - 1; reason = 'close'

        if stop_pct:
            sl = ep * (1 - stop_pct / 100)
            si = np.where(lw <= sl)[0]
            if len(si) > 0 and si[0] < exit_i:
                exit_i = si[0]; reason = 'stop'
        if profit_pct:
            tp = ep * (1 + profit_pct / 100)
            ti = np.where(hgh[:exit_i+1] >= tp)[0]
            if len(ti) > 0 and ti[0] < exit_i:
                exit_i = ti[0]; reason = 'target'

        xp = sl if reason == 'stop' else (tp if reason == 'target' else clos[min(exit_i, n-1)])
        pnl = (xp - ep) / ep * 100
        r = pnl / stop_pct if stop_pct else pnl
        total_r += r; ct += 1
        if r > 0: wins += 1

    label = f'p{profit_pct}_s{stop_pct}' if profit_pct else f'close_s{stop_pct}'
    print(f'{label:>14s}: T={ct:>4d} WR={wins/ct*100:>5.1f}% avg={total_r/ct:>+7.3f}R tot={total_r:>+8.1f}R')
