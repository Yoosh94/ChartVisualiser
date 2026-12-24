"""Final test: enter at breakout, EMA5_4of5 filter at 10:15 (close early if fails)."""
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
RS, RD = 480, 60; RE = RS + RD
PROFIT_PCT, STOP_PCT = 3.0, 0.5
EMA_CHECK = 615.0  # 10:15

trades = []
for sd in all_sds:
    sd_data = session_data[sd]
    jst_m = sd_data['jst']; opn = sd_data['open']
    high = sd_data['high']; low = sd_data['low']
    close = sd_data['close']; jst_fe = sd_data['jst_fe']; n = len(high)

    mask = (jst_m >= RS) & (jst_m < RE)
    idxs = np.where(mask)[0]
    if len(idxs) < 3: continue
    rh = float(high[idxs].max())

    pc = np.where(jst_m >= RE)[0]
    if len(pc) == 0: continue
    brk = np.where(high > rh)[0]
    brk = brk[brk >= pc[0]]
    if len(brk) == 0 or brk[0] >= n - 2: continue
    ei = int(brk[0])
    ep = (float(close[ei]) + float(opn[ei])) / 2

    start = ei + 1
    if start >= n - 1: continue
    clos = close[start:]; hgh = high[start:]; lw = low[start:]
    jstf = jst_fe[start:]; n_rem = len(clos)

    sl = ep * (1 - STOP_PCT / 100)
    si = np.where(lw <= sl)[0]
    stop_idx = int(si[0]) if len(si) > 0 else n_rem

    tp = ep * (1 + PROFIT_PCT / 100)
    ti = np.where(hgh >= tp)[0]
    tgt_idx = int(ti[0]) if len(ti) > 0 else n_rem

    ema_idxs = np.where(jstf >= EMA_CHECK)[0]
    ema_idx = int(ema_idxs[0]) if len(ema_idxs) > 0 else n_rem

    if stop_idx < tgt_idx and stop_idx < ema_idx:
        exit_idx = stop_idx; reason = 'stop'
    elif tgt_idx < stop_idx and tgt_idx < ema_idx:
        exit_idx = tgt_idx; reason = 'target'
    else:
        # Reached 10:15 — check EMA5_4of5 on post-09:00 candles
        c15sd = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
        post9 = c15sd[c15sd['jst_min_fe'] >= 540].head(5)
        ema_pass = len(post9) >= 5 and (post9['close'].values > post9['ema5'].values).sum() >= 4
        if ema_pass:
            exit_idx = min(stop_idx, tgt_idx) if stop_idx < n_rem or tgt_idx < n_rem else n_rem - 1
            reason = 'stop' if stop_idx < tgt_idx else ('target' if tgt_idx < stop_idx else 'close')
        else:
            exit_idx = ema_idx; reason = 'ema_filter'

    xp = sl if reason == 'stop' else (tp if reason == 'target' else clos[min(exit_idx, n_rem-1)])
    pnl = (xp - ep) / ep * 100
    r = pnl / STOP_PCT
    trades.append({'sd': sd, 'year': int(str(sd)[:4]), 'r': round(r,3), 'won': r>0, 'reason': reason})

arr = np.array([t['r'] for t in trades])
print(f'FINAL STRATEGY — Enter at breakout, EMA5_4of5 filter at 10:15, p{PROFIT_PCT}_s{STOP_PCT}')
print(f'{"="*60}')
print(f'Range: 08:00-09:00 JST | Entry: break above range high')
print(f'Filter: close at 10:15 if EMA5_4of5 fails')
print(f'Exit: {PROFIT_PCT}% target / {STOP_PCT}% stop / session close')
print(f'')
print(f'Trades:   {len(trades)}')
print(f'WR:       {(arr>0).mean()*100:.1f}%')
print(f'Avg R:    {arr.mean():+.3f}R')
print(f'Total R:  {arr.sum():+.1f}R')
print(f'')
print(f'Exit reasons:')
for r in ['ema_filter','stop','target','close']:
    ct = sum(1 for t in trades if t['reason']==r)
    sub = np.array([t['r'] for t in trades if t['reason']==r])
    if ct > 0:
        print(f'  {r:<12s}: {ct:>4d} trades, WR={(sub>0).mean()*100:.1f}%, avg={sub.mean():+.3f}R')

print(f'')
print(f'Year-by-year:')
yrs = sorted(set(t['year'] for t in trades))
all_pos = True
for yr in yrs:
    sub = np.array([t['r'] for t in trades if t['year']==yr])
    if sub.sum() <= 0: all_pos = False
    ct = sum(1 for t in trades if t['year']==yr)
    print(f'  {yr}: T={ct:>4d} WR={(sub>0).mean()*100:>5.1f}% avg={sub.mean():>+7.3f}R tot={sub.sum():>+8.1f}R')
print(f'Every year positive: {all_pos}')
