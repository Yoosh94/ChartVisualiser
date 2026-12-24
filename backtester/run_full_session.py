"""
Full-session backtest: best combo on ALL sessions with 07-09 candle range filter.
"""

import pandas as pd, numpy as np, time
from pathlib import Path
from datetime import timedelta
import sys; sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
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
data['session_date'] = data['jst_date']
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)

# Sessions with rollover handling
sessions = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    grp['jst_min_adj'] = grp['jst_min'].astype(float)
    rollover = grp['jst_min'].diff() < -500
    if rollover.any():
        adjust = rollover.cumsum() * 1440
        grp['jst_min_adj'] += adjust
    sessions[sd] = grp

print(f'  {len(data):,} rows, {len(sessions)} sessions, {time.time()-t0:.1f}s', flush=True)

# Load WF dates for tagging
wf = pd.read_excel(OUT / 'jp225_waterfall_analysis.xlsx', sheet_name='Waterfall Days')
wf_dates = set(pd.to_datetime(d).date() for d in wf['Date'])

# ─── Strategy: break_2h_low / time_06 / sl_3pct with range filter ────────
T07, T09 = 420, 540

# Range filter thresholds to test (07-09 candle range %)
min_ranges = [0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1.0]

# Also test whether the 07-09 candle must be bullish (close > open)
direction_filters = [None, 'bullish', 'bearish']

all_results = []
all_trades = []

for min_range_pct in min_ranges:
    for direction in direction_filters:
        label = f'range>{min_range_pct}%'
        if direction: label += f'_{direction}'
        
        trades = []
        for sd in sorted(sessions.keys()):
            sc = sessions[sd]
            is_wf = sd in wf_dates
            
            # ── 07-09 candle filter ──
            early = sc[(sc['jst_min'] >= T07) & (sc['jst_min'] < T09)]
            if len(early) == 0: continue
            
            early_high = early['high'].max()
            early_low = early['low'].min()
            early_open = early.iloc[0]['open']
            early_close = early.iloc[-1]['close']
            early_range_pct = (early_high - early_low) / early_low * 100
            
            # Range filter
            if early_range_pct < min_range_pct: continue
            
            # Direction filter
            if direction == 'bullish' and early_close <= early_open: continue
            if direction == 'bearish' and early_close >= early_open: continue
            
            # ── Entry: break below early low, after 09:00 ──
            support = early_low
            trigger = sc[(sc['jst_min'] >= T09) & (sc['low'] < support)]
            if len(trigger) == 0: continue
            eidx = trigger.index[0]
            ep = sc.loc[eidx, 'close']
            
            # ── Exit: time_06 or stop ──
            post = sc.iloc[eidx+1:]
            if len(post) == 0: continue
            
            highs = post['high'].values
            lows = post['low'].values
            closes = post['close'].values
            jst_min_arr = post['jst_min_adj'].values
            n = len(post)
            cum_low = np.minimum.accumulate(lows)
            cum_high = np.maximum.accumulate(highs)
            
            # Stop: 3% above entry
            stop_price = ep * 1.03
            stop_hit = np.where(highs >= stop_price)[0]
            
            # Time exit: 06:00 JST next day = 30*60 = 1800 min from midnight
            # Actually depends on when session started. Use jst_min_adj.
            # session end is at 06:00 JST = jst_min 0-359, but adjusted by +1440 if cross midnight
            # For sessions that cross midnight, time_06 is at adjusted minute 1800
            exit_hit = np.where(jst_min_arr >= 1800)[0]
            
            if len(stop_hit) > 0:
                xidx = stop_hit[0]
                xp = stop_price
                reason = 'stop'
            elif len(exit_hit) > 0:
                xidx = exit_hit[0]
                xp = lows[xidx]
                reason = 'time_06'
            else:
                xidx = n - 1
                xp = closes[-1]
                reason = 'close'
            
            pnl = (ep - xp) / ep * 100
            xtime = post.iloc[xidx]['jst']
            dur = (xtime - sc.loc[eidx, 'jst']).total_seconds() / 3600
            
            trades.append({
                'sd': sd, 'is_wf': is_wf,
                'early_range_pct': round(early_range_pct, 2),
                'early_direction': 'bullish' if early_close > early_open else 'bearish',
                'entry_time': sc.loc[eidx, 'jst'],
                'entry_price': round(ep, 1),
                'exit_time': xtime,
                'exit_price': round(xp, 1),
                'reason': reason,
                'pnl': round(pnl, 2),
                'dur': round(dur, 1),
                'filter_label': label,
                'min_range_pct': min_range_pct,
                'direction_filter': direction or 'any'
            })
        
        # Aggregate
        df_t = pd.DataFrame(trades)
        if len(df_t) == 0:
            all_results.append({
                'filter': label, 'min_range': min_range_pct, 'direction': direction or 'any',
                'total_trades': 0, 'wf_trades': 0, 'nonwf_trades': 0,
                'win_rate': 0, 'wf_win_rate': 0, 'nonwf_win_rate': 0,
                'avg_pnl': 0, 'wf_avg_pnl': 0, 'nonwf_avg_pnl': 0,
                'total_pnl': 0
            })
            continue
        
        wf_t = df_t[df_t['is_wf']==True]
        nwf_t = df_t[df_t['is_wf']==False]
        
        all_results.append({
            'filter': label,
            'min_range': min_range_pct,
            'direction': direction or 'any',
            'total_trades': len(df_t),
            'wf_trades': len(wf_t),
            'nonwf_trades': len(nwf_t),
            'win_rate': round((df_t['pnl']>0).sum()/len(df_t)*100, 1),
            'wf_win_rate': round((wf_t['pnl']>0).sum()/len(wf_t)*100, 1) if len(wf_t)>0 else 0,
            'nonwf_win_rate': round((nwf_t['pnl']>0).sum()/len(nwf_t)*100, 1) if len(nwf_t)>0 else 0,
            'avg_pnl': round(df_t['pnl'].mean(), 2),
            'wf_avg_pnl': round(wf_t['pnl'].mean(), 2) if len(wf_t)>0 else 0,
            'nonwf_avg_pnl': round(nwf_t['pnl'].mean(), 2) if len(nwf_t)>0 else 0,
            'total_pnl': round(df_t['pnl'].sum(), 1),
            'wf_total_pnl': round(wf_t['pnl'].sum(), 1) if len(wf_t)>0 else 0,
            'nonwf_total_pnl': round(nwf_t['pnl'].sum(), 1) if len(nwf_t)>0 else 0,
            'med_pnl': round(df_t['pnl'].median(), 2),
            'avg_dur': round(df_t['dur'].mean(), 1),
        })
        
        all_trades.append(df_t)
        
        if min_range_pct in [0.0, 0.3, 0.5] and (direction is None or direction == 'bullish'):
            print(f'  {label}: {len(df_t)} trades, WR={all_results[-1]["win_rate"]}%, avg={all_results[-1]["avg_pnl"]}%, '
                  f'tot={all_results[-1]["total_pnl"]}% | '
                  f'WF: {len(wf_t)} trades WR={all_results[-1]["wf_win_rate"]}% | '
                  f'nonWF: {len(nwf_t)} trades WR={all_results[-1]["nonwf_win_rate"]}%',
                  flush=True)

print(f'\nDone. {time.time()-t0:.1f}s', flush=True)

# ─── Results ─────────────────────────────────────────────────────────────────
df_results = pd.DataFrame(all_results)
df_results.to_csv(OUT / 'jp225_full_session_backtest.csv', index=False)

# Only show filters with >= 50 trades to avoid sparsity
valid = df_results[df_results['total_trades'] >= 50].copy()

print('\n' + '='*120)
print('FULL-SESSION BACKTEST: break_2h_low / time_06 / sl_3pct with range filter')
print('='*120)
print(f'{"Filter":<25s} {"Trades":>6s} {"WR%":>6s} {"Avg%":>7s} {"Tot%":>8s} '
      f'{"WF_WR":>6s} {"WF_avg":>7s} {"nWF_WR":>6s} {"nWF_avg":>7s} {"nWF_tot":>8s}')
print('-'*120)
for _, r in valid.sort_values('total_pnl', ascending=False).iterrows():
    f = r['filter']
    print(f'{f:<25s} {r["total_trades"]:>6d} {r["win_rate"]:>5.1f}% {r["avg_pnl"]:>6.2f}% {r["total_pnl"]:>7.1f}% '
          f'{r["wf_win_rate"]:>5.1f}% {r["wf_avg_pnl"]:>6.2f}% '
          f'{r["nonwf_win_rate"]:>5.1f}% {r["nonwf_avg_pnl"]:>6.2f}% {r["nonwf_total_pnl"]:>7.1f}%')

# Summary insight
print('\n--- KEY INSIGHTS ---')
print(f'Unfiltered (range>0%): trades={valid[valid["min_range"]==0.0]["total_trades"].values[0]}, WR={valid[valid["min_range"]==0.0]["win_rate"].values[0]}%')
print()
print('Best filters by TOTAL PNL (>=50 trades):')
for _, r in valid.sort_values('total_pnl', ascending=False).head(10).iterrows():
    print(f'  {r["filter"]:<25s} totPnl={r["total_pnl"]:>+7.1f}% WR={r["win_rate"]:>5.1f}% trades={r["total_trades"]:>4d}')

print()
print('Best filters by NON-WF PNL (>=50 trades):')
for _, r in valid.sort_values('nonwf_total_pnl', ascending=False).head(10).iterrows():
    print(f'  {r["filter"]:<25s} nWF_PnL={r["nonwf_total_pnl"]:>+7.1f}% WR={r["nonwf_win_rate"]:>5.1f}% trades={r["nonwf_trades"]:>4d}')
