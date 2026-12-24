"""
Vectorized JP225 waterfall backtest — row-by-row eliminated.
Entry→candidates for exit, then vectorized argmin for first-hit.
"""

import pandas as pd, numpy as np, time
from pathlib import Path
from datetime import timedelta
from itertools import product
import sys; sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')

t0 = time.time()

# ─── Load ────────────────────────────────────────────────────────────────────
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
data['session_date'] = data['jst_date']
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)
print(f'  {len(data):,} rows, {time.time()-t0:.1f}s', flush=True)

# Sessions
sessions = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    grp['jst_min_from_entry'] = grp['jst_min'].values.astype(float)
    # fix rollover: jst_min should be monotonic within a session
    rollover = grp['jst_min'].diff() < -500
    if rollover.any():
        # session crosses midnight; add 1440 to times after rollover
        adjust = rollover.cumsum() * 1440
        grp['jst_min_from_entry'] += adjust
    sessions[sd] = grp
print(f'  {len(sessions)} sessions, {time.time()-t0:.1f}s', flush=True)

# WF dates
wf = pd.read_excel(OUT / 'jp225_waterfall_analysis.xlsx', sheet_name='Waterfall Days')
wf_dates = [pd.to_datetime(d).date() for d in wf['Date']]
print(f'  {len(wf_dates)} WF dates, {time.time()-t0:.1f}s', flush=True)

# ─── Entry precompute ────────────────────────────────────────────────────────
T07,T09,T10,T12,T15 = 420, 540, 600, 720, 900

entry_cache = {}
for sd in wf_dates:
    sc = sessions.get(sd)
    if sc is None: continue
    r = {}
    e2 = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(e2)>0:
        s=e2['low'].min()
        tr=sc[(sc['jst_min']>=T09)&(sc['low']<s)&(~sc.index.duplicated(keep='first'))]
        if len(tr)>0: r['break_2h_low']=(tr.index[0], sc.loc[tr.index[0],'close'])
    e3 = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T10)]
    if len(e3)>0:
        s=e3['low'].min()
        tr=sc[(sc['jst_min']>=T10)&(sc['low']<s)]
        if len(tr)>0: r['break_3h_low']=(tr.index[0], sc.loc[tr.index[0],'close'])
    e5 = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T12)]
    if len(e5)>0:
        s=e5['low'].min()
        tr=sc[(sc['jst_min']>=T12)&(sc['low']<s)]
        if len(tr)>0: r['break_5h_low']=(tr.index[0], sc.loc[tr.index[0],'close'])
    e12 = sc[sc['jst_min']>=T12]
    if len(e12)>0: r['entry_at_12']=(e12.index[0], sc.loc[e12.index[0],'close'])
    e15 = sc[sc['jst_min']>=T15]
    if len(e15)>0: r['entry_at_15']=(e15.index[0], sc.loc[e15.index[0],'close'])
    entry_cache[sd] = r
print(f'  entries computed, {time.time()-t0:.1f}s', flush=True)

# ─── Backtest entry rules × exit × stop ─────────────────────────────────────
entry_rules = ['break_2h_low','break_3h_low','break_5h_low','entry_at_12','entry_at_15']
exit_rules  = ['time_21','time_00','time_03','time_06','trail_03','trail_05','trail_10']
sl_rules    = ['sl_1pct','sl_2pct','sl_3pct','sl_high']

exit_min_map = {'time_21':21*60, 'time_00':24*60, 'time_03':27*60, 'time_06':30*60}
trail_map   = {'trail_03':0.3, 'trail_05':0.5, 'trail_10':1.0}
stop_map    = {'sl_1pct':1.01, 'sl_2pct':1.02, 'sl_3pct':1.03}

all_trades = []

for day_idx, sd in enumerate(wf_dates):
    t1 = time.time()
    sc = sessions.get(sd)
    entries = entry_cache.get(sd, {})
    if sc is None or len(entries) == 0: continue
    
    for er in entry_rules:
        ei = entries.get(er)
        if ei is None: continue
        eidx, ep = ei
        
        # Post-entry candles (as a view, avoid copies)
        post = sc.iloc[eidx+1:]
        if len(post) == 0: continue
        
        # Pre-computed arrays for this entry
        highs = post['high'].values
        lows = post['low'].values
        closes = post['close'].values
        jst_min_arr = post['jst_min_from_entry'].values  # monotonic, handles midnight
        n = len(post)
        
        cum_low = np.minimum.accumulate(lows)
        cum_high = np.maximum.accumulate(highs)
        
        # For each exit/stop combo
        for xr, sr in product(exit_rules, sl_rules):
            # ── Find exit index ──
            exit_reason = None
            exit_idx_in_post = None
            
            # 1) Stop loss
            if sr == 'sl_high':
                stop_price = sc.loc[:eidx, 'high'].max() * 1.001
            elif sr in stop_map:
                stop_price = ep * stop_map[sr]
            else:
                stop_price = None
            
            if stop_price is not None:
                hit = np.where(highs >= stop_price)[0]
                if len(hit) > 0:
                    exit_idx_in_post = hit[0]
                    exit_reason = 'stop'
                    exit_price = stop_price
            
            # 2) Time exit
            if xr in exit_min_map:
                target_min = exit_min_map[xr]
                hit = np.where(jst_min_arr >= target_min)[0]
                if len(hit) > 0:
                    cand_idx = hit[0]
                    if exit_idx_in_post is None or cand_idx < exit_idx_in_post:
                        exit_idx_in_post = cand_idx
                        exit_reason = 'exit_time'
                        exit_price = lows[cand_idx]
            
            # 3) Trail exit
            if xr in trail_map:
                trail_pct = trail_map[xr]
                bounce = (highs - cum_low) / cum_low * 100
                hit = np.where(bounce >= trail_pct)[0]
                if len(hit) > 0:
                    cand_idx = hit[0]
                    if exit_idx_in_post is None or cand_idx < exit_idx_in_post:
                        exit_idx_in_post = cand_idx
                        exit_reason = 'trail'
                        exit_price = cum_low[cand_idx]
            
            # If none triggered, exit at last candle
            if exit_idx_in_post is None:
                exit_idx_in_post = n - 1
                exit_reason = 'close'
                exit_price = closes[-1]
            
            # Compute P&L
            xp = exit_price
            # For stop: exit at stop_price (loss)
            # For time/trail/close: exit at the calculated price
            pnl = (ep - xp) / ep * 100
            mfe = (ep - cum_low[exit_idx_in_post]) / ep * 100  # positive = good for short
            mae = (cum_high[exit_idx_in_post] - ep) / ep * 100  # positive = bad for short
            
            xtime = post.iloc[exit_idx_in_post]['jst']
            dur = (xtime - sc.loc[eidx, 'jst']).total_seconds() / 3600
            
            all_trades.append(dict(
                sd=sd, er=er, xr=xr, sr=sr,
                et=sc.loc[eidx,'jst'], ep=round(ep,1),
                xt=xtime, xp=round(xp,1),
                reason=exit_reason, pnl=round(pnl,2),
                mfe=round(mfe,2), mae=round(mae,2), dur=round(dur,1)
            ))
    
    elapsed = time.time()-t1
    if day_idx % 50 == 0 or elapsed > 5:
        print(f'  day {day_idx} {sd}: {elapsed:.2f}s ({len(entries)} entries)', flush=True)

print(f'\nTotal: {len(all_trades)} trades, {time.time()-t0:.1f}s', flush=True)

# ─── Results ─────────────────────────────────────────────────────────────────
df = pd.DataFrame(all_trades)
df.to_csv(OUT / 'jp225_backtest_vectorized_raw.csv', index=False)

agg = df.groupby(['er','xr','sr']).agg(
    trades=('pnl','count'),
    wins=('pnl', lambda x: (x>0).sum()),
    win_rate=('pnl', lambda x: round((x>0).sum()/len(x)*100,1)),
    avg_pnl=('pnl','mean'),
    med_pnl=('pnl','median'),
    total_pnl=('pnl','sum'),
    avg_mfe=('mfe','mean'),
    avg_mae=('mae','mean'),
    avg_dur=('dur','mean'),
    max_win=('pnl','max'),
    max_loss=('pnl','min'),
).reset_index()
agg['avg_pnl'] = agg['avg_pnl'].round(2)
agg['med_pnl'] = agg['med_pnl'].round(2)
agg['total_pnl'] = agg['total_pnl'].round(1)
agg['avg_mfe'] = agg['avg_mfe'].round(2)
agg['avg_mae'] = agg['avg_mae'].round(2)
agg['avg_dur'] = agg['avg_dur'].round(1)

# filter: min 5 trades
valid = agg[agg['trades']>=5]

print('\n' + '='*100)
print('TOP 20 BY TOTAL PNL (min 5 trades)')
print('='*100)
for _, r in valid.sort_values('total_pnl', ascending=False).head(20).iterrows():
    print(f'  {r["er"]:<15s} / {r["xr"]:<10s} / {r["sr"]:<10s} | trades={r["trades"]:>3d} wr={r["win_rate"]:>5.1f}% avg={r["avg_pnl"]:>6.2f}% tot={r["total_pnl"]:>7.1f}%')

print('\nTOP 20 BY WIN RATE (min 5 trades)')
print('='*100)
for _, r in valid.sort_values('win_rate', ascending=False).head(20).iterrows():
    print(f'  {r["er"]:<15s} / {r["xr"]:<10s} / {r["sr"]:<10s} | trades={r["trades"]:>3d} wr={r["win_rate"]:>5.1f}% avg={r["avg_pnl"]:>6.2f}% tot={r["total_pnl"]:>7.1f}%')

print('\nTOP 20 BY AVG PNL (min 5 trades)')
print('='*100)
for _, r in valid.sort_values('avg_pnl', ascending=False).head(20).iterrows():
    print(f'  {r["er"]:<15s} / {r["xr"]:<10s} / {r["sr"]:<10s} | trades={r["trades"]:>3d} wr={r["win_rate"]:>5.1f}% avg={r["avg_pnl"]:>6.2f}% tot={r["total_pnl"]:>7.1f}%')

# Best combo details
print('\n' + '='*100)
print('BEST COMBO')
best = valid.sort_values('total_pnl', ascending=False).iloc[0]
print(f'  {best["er"]} / {best["xr"]} / {best["sr"]}')
best_trades = df[(df['er']==best['er'])&(df['xr']==best['xr'])&(df['sr']==best['sr'])].copy()
print(f'  {len(best_trades)} trades, wr={best["win_rate"]}%, avg={best["avg_pnl"]}%')
print('  Bottom 5 (worst trades):')
for _, r in best_trades.sort_values('pnl').head(5).iterrows():
    print(f'    {r["sd"]} pnl={r["pnl"]}% entry={r["et"]} exit={r["xt"]} reason={r["reason"]}'  )

agg.to_csv(OUT / 'jp225_backtest_vectorized_agg.csv', index=False)
print(f'\nSaved. {time.time()-t0:.1f}s total', flush=True)
