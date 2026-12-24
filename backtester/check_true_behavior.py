"""True behavior: profit_1_0_sl_3pct — NO time exits. Only target, stop, or session close."""
import pandas as pd, numpy as np, time, sys, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')
sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
t0 = time.time()

print('Loading...', flush=True)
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
data['jst_hour'] = data['jst'].dt.hour
data['jst_min'] = data['jst'].dt.hour * 60 + data['jst'].dt.minute
data['jst_date'] = data['jst'].dt.date
data['session_date'] = data['jst_date'].astype(object)
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)
data['jst_min_fe'] = data['jst_min'].astype(float)
for sd, grp in data.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    if roll.any(): data.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440

T07, T09 = 420, 540

strategies = [
    ('profit_1pct_sl_3pct', 0.97, 1.0, None),
    ('profit_1pct_sl_1pct', 0.99, 1.0, None),
    ('profit_0_5pct_sl_1pct', 0.99, 0.5, None),
    ('rr_2R_sl_3pct', 0.97, None, 2.0),
    ('trail_2pct_sl_3pct', 0.97, None, None),
]

for strat_name, stop_mult, profit_pct, rr_mult in strategies:
    pnls = []
    for sd, grp in data.groupby('session_date'):
        sc = grp.sort_values('jst_min_fe').reset_index(drop=True)
        asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
        if len(asia) < 3: continue
        trigger = sc[(sc['jst_min']>=T09)&(sc['high']>asia['high'].max())]
        if len(trigger) == 0: continue
        eidx = trigger.index[0]; ep = trigger.iloc[0].open
        
        post = sc.iloc[eidx+1:].reset_index(drop=True)
        if len(post) < 2: continue
        highs = post['high'].values; lows = post['low'].values
        closes = post['close'].values; n = len(highs)
        
        exit_idx = n - 1; exit_reason = 'session_close'
        
        # Stop
        sp = ep * stop_mult
        si = np.where(lows <= sp)[0]
        si = si[0] if len(si) > 0 else n
        if si < exit_idx:
            exit_idx = si; exit_reason = 'stop'
        
        # Profit target
        if profit_pct is not None:
            tp = ep * (1 + profit_pct / 100)
            hit = np.where(highs[:exit_idx+1] >= tp)[0]
            if len(hit) > 0 and hit[0] < exit_idx:
                exit_idx = hit[0]; exit_reason = 'profit_target'
        
        # RR target
        if rr_mult is not None:
            r_dist = abs(ep - sp) / ep
            tp = ep * (1 + r_dist * rr_mult)
            hit = np.where(highs[:exit_idx+1] >= tp)[0]
            if len(hit) > 0 and hit[0] < exit_idx:
                exit_idx = hit[0]; exit_reason = 'rr_target'
        
        # Trailing stop: exit when price pulls back X% from high
        if profit_pct is None and rr_mult is None:
            cum_high = np.maximum.accumulate(highs[:exit_idx+1])
            pb = (cum_high - lows[:exit_idx+1]) / cum_high * 100
            trail_hit = np.where(pb >= 2.0)[0]  # trail 2%
            if len(trail_hit) > 0 and trail_hit[0] < exit_idx:
                exit_idx = trail_hit[0]; exit_reason = 'trail_2pct'
        
        xp = sp if exit_reason == 'stop' else closes[min(exit_idx, n-1)]
        pnl = (xp - ep) / ep * 100
        pnls.append({'exit_reason': exit_reason, 'pnl': pnl})
    
    df = pd.DataFrame(pnls)
    arr = df['pnl'].values
    
    print(f'\n{"="*70}')
    print(f'{strat_name}:')
    print(f'  Trades: {len(df)}  WR: {(arr>0).mean()*100:.1f}%  '
          f'Avg: {arr.mean():+.3f}%  Total: {arr.sum():+.1f}%')
    
    for reason, grp in df.groupby('exit_reason'):
        garr = grp['pnl'].values
        print(f'  {reason:<20s}: T={len(grp):>4d}  WR={(garr>0).mean()*100:>5.1f}%  '
              f'avg={garr.mean():>+6.3f}%  min={garr.min():+.3f}%  max={garr.max():+.3f}%')

    wins = arr[arr > 0]; losses = arr[arr <= 0]
    if len(wins) > 0:
        print(f'  Avg winner: {wins.mean():+.3f}%  Avg loser: {losses.mean():+.3f}%  '
              f'R:R (win/loss ratio): {abs(wins.mean()/losses.mean()):.2f}:1')

print(f'\nDone. {time.time()-t0:.1f}s')
