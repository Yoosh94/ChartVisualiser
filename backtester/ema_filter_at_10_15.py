"""
Test: enter at breakout price, EMA5_4of5 filter at 10:15 to decide keep-or-close.
Stop/target active from entry. At 10:15: if filter fails, close at market.
No forward-looking data.
"""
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

# 15m candles with EMA5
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
RS, RD = 480, 60; RE = RS + RD  # 08:00-09:00

# Exit configs to test: (profit%, stop%)
# The stop/target are active from entry onwards
exits_to_test = [(3.0, 0.5), (2.0, 0.5), (1.5, 0.5), (1.0, 0.5),
                 (3.0, 1.0), (2.0, 1.0), (1.5, 1.0), (1.0, 1.0),
                 (3.0, 3.0), (2.0, 3.0)]

for PROFIT_PCT, STOP_PCT in exits_to_test:
    trades = []
    
    for sd in all_sds:
        sd_data = session_data[sd]
        jst_m = sd_data['jst']; opn = sd_data['open']
        high = sd_data['high']; low = sd_data['low']
        close = sd_data['close']; jst_fe = sd_data['jst_fe']
        n = len(high)

        # 08:00-09:00 range
        mask = (jst_m >= RS) & (jst_m < RE)
        idxs = np.where(mask)[0]
        if len(idxs) < 3: continue
        rh = float(high[idxs].max())

        # Breakout after 09:00
        post_candidates = np.where(jst_m >= RE)[0]
        if len(post_candidates) == 0: continue
        post_idx = int(post_candidates[0])
        brk = np.where(high > rh)[0]
        brk = brk[brk >= post_idx]
        if len(brk) == 0 or brk[0] >= n - 2: continue
        ei = int(brk[0])
        ep = (float(close[ei]) + float(opn[ei])) / 2

        # Simulate trade from entry onwards
        start = ei + 1
        if start >= n - 1: continue
        clos = close[start:]; hgh = high[start:]; lw = low[start:]
        jstf = jst_fe[start:]; n_rem = len(clos)

        EMA_CHECK_TIME = 615.0  # 10:15 in jst_min_fe (540+75)

        # Find stop/target hit indices
        sl = ep * (1 - STOP_PCT / 100)
        si = np.where(lw <= sl)[0]
        stop_idx = int(si[0]) if len(si) > 0 else n_rem

        tp = ep * (1 + PROFIT_PCT / 100)
        ti = np.where(hgh >= tp)[0]
        target_idx = int(ti[0]) if len(ti) > 0 else n_rem

        # Find 10:15 index
        ema_idx = int(np.where(jstf >= EMA_CHECK_TIME)[0][0]) if len(np.where(jstf >= EMA_CHECK_TIME)[0]) > 0 else n_rem

        # Determine what happens first: stop, target, or 10:15 check
        if stop_idx < target_idx and stop_idx < ema_idx:
            exit_idx = stop_idx; reason = 'stop'
        elif target_idx < stop_idx and target_idx < ema_idx:
            exit_idx = target_idx; reason = 'target'
        else:
            # We reach 10:15 — check EMA filter
            c15sd = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
            post9 = c15sd[c15sd['jst_min_fe'] >= 540].head(5)
            ema_pass = len(post9) >= 5 and (post9['close'].values > post9['ema5'].values).sum() >= 4
            
            if ema_pass:
                # EMA passed — continue with stop/target for rest of session
                if stop_idx < target_idx:
                    exit_idx = stop_idx; reason = 'stop'
                elif target_idx < stop_idx:
                    exit_idx = target_idx; reason = 'target'
                else:
                    exit_idx = n_rem - 1; reason = 'close'
            else:
                # EMA failed — close at 10:15
                exit_idx = ema_idx; reason = 'ema_filter'

        xp = sl if reason == 'stop' else \
             (tp if reason == 'target' else clos[min(exit_idx, n_rem-1)])
        pnl = (xp - ep) / ep * 100
        r = pnl / STOP_PCT

        trades.append({'sd': sd, 'r': round(r,3), 'won': r>0, 'reason': reason,
                       'year': int(str(sd)[:4])})

    arr = np.array([t['r'] for t in trades])
    label = f'p{PROFIT_PCT}_s{STOP_PCT}'
    print(f'{label:>14s}: T={len(trades):>4d} WR={(arr>0).mean()*100:>5.1f}% '
          f'avg={arr.mean():>+7.3f}R tot={arr.sum():>+8.1f}R  '
          f'early={(pd.DataFrame(trades)["reason"]=="ema_filter").sum():>4d} '
          f'stop={(pd.DataFrame(trades)["reason"]=="stop").sum():>4d} '
          f'target={(pd.DataFrame(trades)["reason"]=="target").sum():>4d} '
          f'close={(pd.DataFrame(trades)["reason"]=="close").sum():>4d}')
