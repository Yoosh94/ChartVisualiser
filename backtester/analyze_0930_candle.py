"""
Analyze 09:00-09:30 JST (Tokyo cash open) candle as entry criteria.

Thesis: On WF days, price sells off aggressively in the first 30 min of Tokyo cash.
We can wait for this selloff, enter at 09:30, stop above 09:30 high.
"""

import pandas as pd, numpy as np, time
from pathlib import Path
from datetime import timedelta

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT  = Path(r'C:\personalDev\ChartVisualiser\backtester\public')

t0 = time.time()

# ─── Load ──────────────────────────────────────────────────────────────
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

# ─── Sessions ──────────────────────────────────────────────────────────
sessions = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    grp['jst_min_fe'] = grp['jst_min'].values.astype(float)
    rollover = grp['jst_min'].diff() < -500
    if rollover.any():
        adjust = rollover.cumsum() * 1440
        grp['jst_min_fe'] += adjust
    sessions[sd] = grp
print(f'  {len(sessions)} sessions, {time.time()-t0:.1f}s', flush=True)

# ─── WF dates ──────────────────────────────────────────────────────────
wf = pd.read_excel(OUT / 'jp225_waterfall_analysis.xlsx', sheet_name='Waterfall Days')
wf_dates = set(pd.to_datetime(d).date() for d in wf['Date'])
print(f'  {len(wf_dates)} WF dates', flush=True)

# ─── Extract 09:00-09:30 candle & full-session data per session ────────
# JST minutes: 540 = 09:00, 570 = 09:30
T0930 = 570

rows = []
for sd, sc in sorted(sessions.items()):
    is_wf = sd in wf_dates

    # 09:00-09:30 candles
    c30 = sc[(sc['jst_min'] >= 540) & (sc['jst_min'] < 570)]
    if len(c30) == 0:
        continue

    c30_open  = c30.iloc[0].open
    c30_high = c30['high'].max()
    c30_low  = c30['low'].min()
    c30_close = c30.iloc[-1].close
    c30_range_pct = (c30_high - c30_low) / c30_low * 100
    c30_body_pct  = abs(c30_close - c30_open) / c30_open * 100
    c30_bearish = c30_close < c30_open
    c30_range_body_ratio = c30_body_pct / c30_range_pct if c30_range_pct > 0 else 0
    # Lower wick for bearish candle = (close - low) / range (close < open)
    if c30_bearish:
        c30_lower_wick_pct = (c30_close - c30_low) / (c30_high - c30_low) * 100 if c30_high > c30_low else 0
    else:
        c30_lower_wick_pct = (c30_open - c30_low) / (c30_high - c30_low) * 100 if c30_high > c30_low else 0

    # 07:00-09:00 Asia low (for reference)
    asia = sc[(sc['jst_min'] >= 420) & (sc['jst_min'] < 540)]
    asia_low  = asia['low'].min() if len(asia) > 0 else sc['low'].min()
    asia_high = asia['high'].max() if len(asia) > 0 else sc['high'].max()

    # Does 09:30 candle break below Asia low?
    broke_asia_low = c30_low < asia_low

    # 07:00-09:00 last close (price just before Tokyo open)
    asia_last_close = asia.iloc[-1].close if len(asia) > 0 else c30_open

    # Full session stats
    sess_high = sc['high'].max()
    sess_low  = sc['low'].min()
    sess_open = sc.iloc[0].open
    sess_close = sc.iloc[-1].close
    sess_pnl = (sess_close - c30_open) / c30_open * 100  # from 09:00 open

    # Break logic: if we short at 09:30, stop = c30_high, hold to close
    if c30_bearish:
        short_entry_price = c30_close
        sl_price = c30_high * 1.001
        # Exit at session low, or close, or stop
        # Find first time after 09:30 that hits stop
        post = sc[sc['jst_min_fe'] >= T0930].iloc[1:]  # skip the 09:30 candle itself
        if len(post) > 0:
            stop_hit_idx = np.where(post['high'].values >= sl_price)[0]
            if len(stop_hit_idx) > 0:
                exit_price = sl_price
                exit_reason = 'stop'
                hit_jst = post.iloc[stop_hit_idx[0]].jst
            else:
                exit_price = post.iloc[-1].close
                exit_reason = 'close'
                hit_jst = post.iloc[-1].jst
            pnl_simple = (short_entry_price - exit_price) / short_entry_price * 100

            # Also compute MFE/MAE
            arr_low = post['low'].values
            arr_high = post['high'].values
            cum_low = np.minimum.accumulate(arr_low)
            cum_high = np.maximum.accumulate(arr_high)
            mfe = (short_entry_price - cum_low[-1]) / short_entry_price * 100
            mae = (cum_high[-1] - short_entry_price) / short_entry_price * 100
        else:
            pnl_simple = 0
            exit_reason = 'no_post'
            stop_hit = False
    else:
        pnl_simple = 0
        exit_reason = 'no_short'
        stop_hit = False

    rows.append(dict(
        sd=sd, is_wf=is_wf,
        c30_open=c30_open, c30_high=c30_high, c30_low=c30_low, c30_close=c30_close,
        c30_range_pct=round(c30_range_pct,3),
        c30_body_pct=round(c30_body_pct,3),
        c30_bearish=c30_bearish,
        c30_range_body_ratio=round(c30_range_body_ratio,2),
        c30_lower_wick_pct=round(c30_lower_wick_pct,1),
        asia_low=asia_low, asia_high=asia_high, asia_last_close=asia_last_close,
        broke_asia_low=broke_asia_low,
        sess_range_pct=(sess_high-sess_low)/sess_low*100,
        sess_direction='bearish' if sess_close < sess_open else 'bullish',
        entry_at_0930=c30_close if c30_bearish else None,
        stop_at_0930_high=c30_high*1.001 if c30_bearish else None,
        pnl_short_stop=round(pnl_simple,2),
        exit_reason=exit_reason,
    ))

df = pd.DataFrame(rows)
wf_mask = df['is_wf']
print(f'\n{len(df)} sessions with 09:00-09:30 data ({wf_mask.sum()} WF)', flush=True)

# ─── 1. 09:00-09:30 candle comparison ──────────────────────────────────
print('\n' + '=' * 80)
print('09:00-09:30 CANDLE CHARACTERISTICS')
print('=' * 80)

for col in ['c30_range_pct','c30_body_pct','c30_range_body_ratio','c30_lower_wick_pct']:
    wf_v = df.loc[wf_mask, col]
    nwf_v = df.loc[~wf_mask, col]
    print(f'\n{col}:')
    print(f'  WF:    mean={wf_v.mean():.3f} median={wf_v.median():.3f} std={wf_v.std():.3f}')
    print(f'  nonWF: mean={nwf_v.mean():.3f} median={nwf_v.median():.3f} std={nwf_v.std():.3f}')
    # Effect size
    pooled_std = np.sqrt((wf_v.std()**2 + nwf_v.std()**2) / 2)
    es = (wf_v.mean() - nwf_v.mean()) / pooled_std if pooled_std > 0 else 0
    print(f'  effect size: {es:.3f}')

# ─── 2. Bearish candle rates ───────────────────────────────────────────
print('\n' + '=' * 80)
print('BEARISH CANDLE RATE')
print('=' * 80)
wf_bear  = wf_mask & df['c30_bearish']
nwf_bear = (~wf_mask) & df['c30_bearish']
print(f'  WF days with bearish 09:00-09:30:  {wf_bear.sum()} / {wf_mask.sum()} = {wf_bear.sum()/wf_mask.sum()*100:.1f}%')
print(f'  Non-WF days with bearish 09:00-09:30: {nwf_bear.sum()} / {(~wf_mask).sum()} = {nwf_bear.sum()/(~wf_mask).sum()*100:.1f}%')

# ─── 3. Break of Asia low ──────────────────────────────────────────────
print('\n' + '=' * 80)
print('BREAK OF ASIA LOW (07:00-09:00) DURING 09:00-09:30')
print('=' * 80)
wf_break  = wf_mask & df['broke_asia_low']
nwf_break = (~wf_mask) & df['broke_asia_low']
print(f'  WF days that broke Asia low:  {wf_break.sum()} / {wf_mask.sum()} = {wf_break.sum()/wf_mask.sum()*100:.1f}%')
print(f'  Non-WF days that broke Asia low: {nwf_break.sum()} / {(~wf_mask).sum()} = {nwf_break.sum()/(~wf_mask).sum()*100:.1f}%')

# ─── 4. Cross-tab: bearish × break_asia ────────────────────────────────
print('\n' + '=' * 80)
print('CONTINGENCY: BEARISH 09:00-09:30 × BROKE ASIA LOW')
print('=' * 80)
for bear in [True, False]:
    for brk in [True, False]:
        m = (df['c30_bearish'] == bear) & (df['broke_asia_low'] == brk)
        tot = m.sum()
        wf_n = (m & wf_mask).sum()
        pct = wf_n / tot * 100 if tot > 0 else 0
        print(f'  bearish={bear:>5} break_asia={brk:>5}: {tot:>5d} sess ({wf_n:>3d} WF = {pct:>5.1f}%)')

# ─── 5. Simple strategy: short at 09:30 if bearish ─────────────────────
print('\n' + '=' * 80)
print('SIMPLE STRATEGY: SHORT AT 09:30 IF BEARISH CANDLE')
print('  Enter at 09:30 close, stop at 09:30 high + 0.1%, hold to close')
print('=' * 80)
strat = df[df['c30_bearish']].copy()
print(f'  Total bearish sessions: {len(strat)}')
wf_strat = strat[strat['is_wf']]
nwf_strat = strat[~strat['is_wf']]
print(f'    WF:    {len(wf_strat)}  non-WF: {len(nwf_strat)}')
print(f'    WF capture rate: {len(wf_strat)}/{wf_mask.sum()} = {len(wf_strat)/wf_mask.sum()*100:.1f}%')
print(f'    Precision: {len(wf_strat)}/{len(strat)} = {len(wf_strat)/len(strat)*100:.1f}%')
print(f'    Avg P&L (WF): {wf_strat["pnl_short_stop"].mean():+.3f}%')
print(f'    Avg P&L (non-WF): {nwf_strat["pnl_short_stop"].mean():+.3f}%')
print(f'    Avg P&L (all): {strat["pnl_short_stop"].mean():+.3f}%')
print(f'    Win rate (all): {(strat["pnl_short_stop"]>0).sum()}/{len(strat)} = {(strat["pnl_short_stop"]>0).sum()/len(strat)*100:.1f}%')
print(f'    Win rate (WF): {(wf_strat["pnl_short_stop"]>0).sum()}/{len(wf_strat)} = {(wf_strat["pnl_short_stop"]>0).sum()/len(wf_strat)*100:.1f}%')
print(f'    Win rate (non-WF): {(nwf_strat["pnl_short_stop"]>0).sum()}/{len(nwf_strat)} = {(nwf_strat["pnl_short_stop"]>0).sum()/len(nwf_strat)*100:.1f}%')
print(f'    Stops hit: {(strat["exit_reason"]=="stop").sum()}/{len(strat)} = {(strat["exit_reason"]=="stop").sum()/len(strat)*100:.1f}%')

# ─── 6. Refine: add criteria on 09:00-09:30 candle size ────────────────
print('\n' + '=' * 80)
print('REFINED: FILTER BY CANDLE SIZE (range_pct threshold)')
print('=' * 80)
for thresh in [0.05, 0.1, 0.15, 0.2, 0.3]:
    sub = strat[strat['c30_range_pct'] >= thresh]
    if len(sub) < 5: continue
    wf_sub = sub[sub['is_wf']]
    precision = len(wf_sub) / len(sub) * 100
    recall = len(wf_sub) / wf_mask.sum() * 100
    wr = (sub['pnl_short_stop'] > 0).sum() / len(sub) * 100
    avg_pnl = sub['pnl_short_stop'].mean()
    print(f'  range >= {thresh:.2f}%: {len(sub):>4d} t   P={precision:>5.1f}%  R={recall:>5.1f}%  WR={wr:>5.1f}%  avgP={avg_pnl:+.3f}%')

# ─── 7. Refine: body/range ratio ───────────────────────────────────────
print('\n' + '=' * 80)
print('REFINED: FILTER BY BODY/RANGE RATIO')
print('=' * 80)
for thresh in [0.3, 0.5, 0.7]:
    sub = strat[strat['c30_range_body_ratio'] >= thresh]
    if len(sub) < 5: continue
    wf_sub = sub[sub['is_wf']]
    precision = len(wf_sub) / len(sub) * 100
    recall = len(wf_sub) / wf_mask.sum() * 100
    wr = (sub['pnl_short_stop'] > 0).sum() / len(sub) * 100
    avg_pnl = sub['pnl_short_stop'].mean()
    print(f'  body/range >= {thresh:.1f}: {len(sub):>4d} t   P={precision:>5.1f}%  R={recall:>5.1f}%  WR={wr:>5.1f}%  avgP={avg_pnl:+.3f}%')

# ─── 8. Refine: bearish AND broke Asia low ─────────────────────────────
print('\n' + '=' * 80)
print('REFINED: BEARISH AND BROKE ASIA LOW')
print('=' * 80)
sub = strat[strat['broke_asia_low']]
wf_sub = sub[sub['is_wf']]
precision = len(wf_sub) / len(sub) * 100
recall = len(wf_sub) / wf_mask.sum() * 100
wr = (sub['pnl_short_stop'] > 0).sum() / len(sub) * 100
avg_pnl = sub['pnl_short_stop'].mean()
print(f'  {len(sub):>4d} t   P={precision:>5.1f}%  R={recall:>5.1f}%  WR={wr:>5.1f}%  avgP={avg_pnl:+.3f}%')

# ─── 9. Full session summary for bearish-entry days ────────────────────
print('\n' + '=' * 80)
print('FULL SESSION BEHAVIOR AFTER BEARISH 09:00-09:30 ENTRY')
print('=' * 80)
for bear in [True, False]:
    sub = df[df['c30_bearish'] == bear]
    wf_s = sub[sub['is_wf']]
    nwf_s = sub[~sub['is_wf']]
    print(f'\nAfter {"BEARISH" if bear else "BULLISH"} 09:00-09:30:')
    print(f'  WF days:    avg range={wf_s["sess_range_pct"].mean():.2f}%  bearish={((wf_s["sess_direction"]=="bearish").sum()/len(wf_s)*100):.1f}%')
    print(f'  non-WF days: avg range={nwf_s["sess_range_pct"].mean():.2f}%  bearish={((nwf_s["sess_direction"]=="bearish").sum()/len(nwf_s)*100):.1f}%')

# ─── 10. Save ──────────────────────────────────────────────────────────
df.to_csv(OUT / 'jp225_c0930_candle_analysis.csv', index=False)
print(f'\nSaved. {time.time()-t0:.1f}s total')
