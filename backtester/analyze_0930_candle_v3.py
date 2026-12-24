"""
V3: Combine best 09:00-09:30 filters + stop optimization + post-0930 analysis.
Also test: structure break as entry (not bearish candle), and 09:30-10:00 behavior.
"""

import pandas as pd, numpy as np, time
from pathlib import Path
from datetime import timedelta
from itertools import product

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT  = Path(r'C:\personalDev\ChartVisualiser\backtester\public')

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
print(f'  {len(data):,} rows', flush=True)

sessions = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    grp['jst_min_fe'] = grp['jst_min'].values.astype(float)
    rollover = grp['jst_min'].diff() < -500
    if rollover.any():
        adjust = rollover.cumsum() * 1440
        grp['jst_min_fe'] += adjust
    sessions[sd] = grp
print(f'  {len(sessions)} sessions', flush=True)

wf = pd.read_excel(OUT / 'jp225_waterfall_analysis.xlsx', sheet_name='Waterfall Days')
wf_dates = set(pd.to_datetime(d).date() for d in wf['Date'])
print(f'  {len(wf_dates)} WF dates', flush=True)

# ─── Build session features ───────────────────────────────────────────
results = []
for sd, sc in sorted(sessions.items()):
    is_wf = sd in wf_dates
    T07,T09,T0915,T0930,T10 = 420, 540, 555, 570, 600

    # Asia window
    asia = sc[(sc['jst_min'] >= T07) & (sc['jst_min'] < T09)]
    if len(asia) == 0:
        continue
    asia_low = asia['low'].min()
    asia_high = asia['high'].max()
    asia_open = asia.iloc[0].open
    asia_close = asia.iloc[-1].close
    asia_range = (asia_high - asia_low) / asia_low * 100
    asia_is_bearish = asia_close < asia_open

    # Does break of Asia low occur?
    post_asia = sc[sc['jst_min_fe'] >= T09]
    break_mask = post_asia['low'] < asia_low
    triggers_break = break_mask.any()
    if not triggers_break:
        continue
    break_idx = break_mask.idxmax()
    break_jst_min = sc.loc[break_idx, 'jst_min']

    # ── 09:00-09:30 candle ────────────────────────────────────────────
    c30 = sc[(sc['jst_min'] >= 540) & (sc['jst_min'] < 570)]
    if len(c30) == 0:
        continue
    c30_open  = c30.iloc[0].open
    c30_high  = c30['high'].max()
    c30_low   = c30['low'].min()
    c30_close = c30.iloc[-1].close
    c30_range = (c30_high - c30_low) / c30_low * 100
    c30_body  = abs(c30_close - c30_open) / c30_open * 100
    c30_bearish = c30_close < c30_open
    c30_ret = (c30_close - c30_open) / c30_open * 100
    c30_body_range = c30_body / c30_range if c30_range > 0 else 0
    c30_broke_asia = c30_low < asia_low
    c30_upper_wick = (c30_high - max(c30_open, c30_close)) / (c30_high - c30_low) * 100 if c30_range > 0 and c30_high > c30_low else 50
    c30_lower_wick = (min(c30_open, c30_close) - c30_low) / (c30_high - c30_low) * 100 if c30_range > 0 and c30_high > c30_low else 50

    # ── Post 09:30 behavior (for later analysis) ──────────────────────
    post_c30 = sc[sc['jst_min_fe'] >= T0930]
    # 09:30-10:00 window
    c30_10 = sc[(sc['jst_min_fe'] >= T0930) & (sc['jst_min_fe'] < T10)]
    c30_10_low = c30_10['low'].min() if len(c30_10) > 0 else None
    c30_10_high = c30_10['high'].max() if len(c30_10) > 0 else None
    c30_10_close = c30_10.iloc[-1].close if len(c30_10) > 0 else None
    # Did 09:30-10:00 go lower than 09:30 close?
    c30_10_continued = (c30_10_low is not None) and (c30_10_low < c30_close)

    # Full session
    sess_low = sc['low'].min()
    sess_close = sc.iloc[-1].close
    full_pnl_from_0930 = (sess_close - c30_close) / c30_close * 100

    # ── Strategy: short at 0930, different stops ────────────────────────
    for stop_mult in [1.001, 1.003, 1.005, 1.01]:
        if not c30_bearish:
            continue
        entry_p = c30_close
        stop_p = c30_high * stop_mult
        post = sc[sc['jst_min_fe'] > T0930]
        if len(post) == 0:
            continue
        stop_hit = np.any(post['high'].values >= stop_p)
        if stop_hit:
            exit_p = stop_p
        else:
            exit_p = post.iloc[-1].close
        pnl = (entry_p - exit_p) / entry_p * 100
        mfe = (entry_p - post['low'].min()) / entry_p * 100
        mae = (post['high'].max() - entry_p) / entry_p * 100

        # Additional stop: Asia low stop (stop below Asia low, not 09:30 high)
        # This is the "break of Asia low" type stop
        stop_asia_low = asia_low * 0.999

        results.append(dict(
            sd=sd, is_wf=is_wf,
            asia_range=round(asia_range,3), asia_bearish=asia_is_bearish,
            c30_range=round(c30_range,3), c30_body=round(c30_body,3),
            c30_ret=round(c30_ret,3), c30_bearish=c30_bearish,
            c30_body_range=round(c30_body_range,2),
            c30_upper_wick=round(c30_upper_wick,1), c30_lower_wick=round(c30_lower_wick,1),
            c30_broke_asia=c30_broke_asia,
            break_jst_min=break_jst_min,
            c30_10_continued=c30_10_continued if c30_bearish else False,
            # Strategy params
            entry_p=round(entry_p,1), stop_p=round(stop_p,1),
            stop_mult=stop_mult,
            pnl=round(pnl,2), mfe=round(mfe,2), mae=round(mae,2),
            stop_hit=stop_hit,
            full_pnl_from_0930=round(full_pnl_from_0930,2),
        ))

df = pd.DataFrame(results)
print(f'{len(df)} trades across stop levels', flush=True)

# ─── Results by filter combo × stop level ─────────────────────────────
def combo_pnl(mask, label, df, stops=[1.001, 1.003, 1.005, 1.01]):
    """Compute PnL for a filter combo at each stop level"""
    sub = df[mask]
    if len(sub) < 5:
        return
    tot_wf = sub['is_wf'].sum()
    tot_all = len(sub)
    print(f'\n{label}  (T={tot_all}, WF={tot_wf}, P={tot_wf/tot_all*100:.1f}%)')
    for sm in stops:
        sm_sub = sub[sub['stop_mult'] == sm]
        if len(sm_sub) == 0:
            continue
        avg = sm_sub['pnl'].mean()
        wr = (sm_sub['pnl'] > 0).mean() * 100
        tot = sm_sub['pnl'].sum()
        wf_avg = sm_sub[sm_sub['is_wf']]['pnl'].mean() if sm_sub['is_wf'].any() else 0
        nwf_avg = sm_sub[~sm_sub['is_wf']]['pnl'].mean() if (~sm_sub['is_wf']).any() else 0
        stop_pct = sm_sub['stop_hit'].mean() * 100
        print(f'    stop=1.{sm*1000-1000:03.0f}  avg={avg:+.3f}%  WR={wr:.1f}%  tot={tot:+.1f}%  '
              f'WF_avg={wf_avg:+.3f}%  nWF_avg={nwf_avg:+.3f}%  stop%={stop_pct:.0f}%')

print('\n' + '='*100)
print('BASELINE: ALL BEARISH 09:00-09:30')
combo_pnl(df['c30_bearish'], 'All bearish', df)

print('\n' + '='*100)
print('FILTER: CLEAN BODY CANDLE')
combo_pnl(df['c30_body_range'] >= 0.8, 'body_range >= 0.8', df)
combo_pnl(df['c30_body_range'] >= 0.7, 'body_range >= 0.7', df)

print('\n' + '='*100)
print('FILTER: LARGE RANGE + CLEAN BODY')
combo_pnl((df['c30_range'] >= 0.5) & (df['c30_body_range'] >= 0.7),
          'range>=0.5 & body_range>=0.7', df)
combo_pnl((df['c30_range'] >= 0.3) & (df['c30_body_range'] >= 0.8),
          'range>=0.3 & body_range>=0.8', df)

print('\n' + '='*100)
print('FILTER: LOW WICK (no rejection)')
combo_pnl(df['c30_upper_wick'] < 25, 'upper_wick < 25%', df)
combo_pnl(df['c30_lower_wick'] < 15, 'lower_wick < 15%', df)
combo_pnl((df['c30_upper_wick'] < 25) & (df['c30_lower_wick'] < 25),
          'both wicks < 25%', df)

print('\n' + '='*100)
print('FILTER: BROKE ASIA LOW')
combo_pnl(df['c30_broke_asia'], 'broke asia low', df)

print('\n' + '='*100)
print('FILTER: ASIA BEARISH')
combo_pnl(df['asia_bearish'], 'asia bearish', df)

print('\n' + '='*100)
print('FILTER: ASIA WAS DOWN (bearish)')
combo_pnl(df['asia_bearish'] & (df['c30_body_range'] >= 0.7),
          'asia bearish + body_range>=0.7', df)

# The "tight stop" variant: no stop, just trail
print('\n' + '='*100)
print('NO STOP VARIANT: short at 09:30, hold to close (no stop)')
no_stop = df[(df['c30_bearish']) & (df['stop_mult'] == 1.01)].copy()
# Recompute with no stop
for idx, row in no_stop.iterrows():
    sc = sessions.get(row['sd'])
    if sc is None: continue
    post = sc[sc['jst_min_fe'] > 570]
    if len(post) == 0: continue
    no_stop.loc[idx, 'pnl'] = (row['entry_p'] - post.iloc[-1].close) / row['entry_p'] * 100
avg = no_stop['pnl'].mean()
wr = (no_stop['pnl'] > 0).mean() * 100
tot = no_stop['pnl'].sum()
wf_avg = no_stop[no_stop['is_wf']]['pnl'].mean()
nwf_avg = no_stop[~no_stop['is_wf']]['pnl'].mean()
print(f'  T={len(no_stop)}  avg={avg:+.3f}%  WR={wr:.1f}%  tot={tot:+.1f}%')
print(f'  WF avg={wf_avg:+.3f}%  nWF avg={nwf_avg:+.3f}%')

# ─── KEY INSIGHT: WHERE DO NON-WF REVERSALS HAPPEN? ───────────────────
print('\n' + '='*100)
print('NON-WF REVERSAL ANALYSIS (bearish 09:00-09:30 that went to stop)')
print('='*100)
nonwf_stopped = df[(df['c30_bearish']) & (~df['is_wf']) & (df['stop_hit']) & (df['stop_mult']==1.001)]
if len(nonwf_stopped) > 0:
    print(f'  {len(nonwf_stopped)} non-WF trades hit stop')
    print(f'  Avg time from break to stop: computing...')
    # When do stops hit? (using the session data)
    for _, row in nonwf_stopped.head(10).iterrows():
        sc = sessions.get(row['sd'])
        if sc is None: continue
        post = sc[sc['jst_min_fe'] > 570]
        if len(post) == 0: continue
        stop_hit_idx = np.where(post['high'].values >= row['stop_p'])[0]
        stop_jst = post.iloc[stop_hit_idx[0]].jst if len(stop_hit_idx) > 0 else None
        print(f'    {row["sd"]}: stop at {stop_jst} (stop_p={row["stop_p"]:.1f}, range={row["c30_range"]:.2f}%)')

print(f'\n  Total non-WF bearish: {(~df["is_wf"] & df["c30_bearish"] & (df["stop_mult"]==1.001)).sum()}')
print(f'  Non-WF that hit stop: {len(nonwf_stopped)}')
print(f'  Non-WF that missed stop: {(~df["is_wf"] & df["c30_bearish"] & (~df["stop_hit"]) & (df["stop_mult"]==1.001)).sum()}')

# ─── Post-stop behavior: does the day reverse or continue? ────────────
print('\n' + '='*100)
print('POST-STOP SESSION BEHAVIOR (non-WF, bearish, hit stop)')
print('='*100)
for _, row in nonwf_stopped.iterrows():
    sc = sessions.get(row['sd'])
    if sc is None: continue
    sess_close = sc.iloc[-1].close
    # If we got stopped, what does the rest of the day look like?
    full_pnl = (row['entry_p'] - sess_close) / row['entry_p'] * 100
    print(f'  {row["sd"]}: entry={row["entry_p"]:.1f} stop={row["stop_p"]:.1f} '
          f'close={sess_close:.1f} full_pnl={full_pnl:+.2f}% '
          f'(range={row["c30_range"]:.2f}%)')

print(f'\nDone. {time.time()-t0:.1f}s', flush=True)
