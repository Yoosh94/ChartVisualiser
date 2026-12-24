"""
Deeper 09:00-09:30 analysis — entry criteria + stop optimization.

We know:
- Bearish 09:00-09:30 alone = 69% recall but only 22% precision
- Need to find what distinguishes the WF bearish-opens from non-WF bearish-opens
"""

import pandas as pd, numpy as np, time
from pathlib import Path
from datetime import timedelta
from itertools import product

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

# Reduce to break_2h_low sessions (our base universe)
# This matches what run_bt_v2 does: only sessions that trigger break_2h_low
T07,T09,T10 = 420, 540, 600

rows = []
for sd, sc in sorted(sessions.items()):
    is_wf = sd in wf_dates

    # Does it trigger break_2h_low?
    asia = sc[(sc['jst_min'] >= T07) & (sc['jst_min'] < T09)]
    if len(asia) == 0:
        continue
    asia_low  = asia['low'].min()
    asia_high = asia['high'].max()
    asia_open = asia.iloc[0].open
    asia_close = asia.iloc[-1].close
    asia_range = (asia_high - asia_low) / asia_low * 100
    asia_direction = 'bearish' if asia_close < asia_open else 'bullish'

    post_asia = sc[(sc['jst_min'] >= T09)]
    break_candidates = post_asia[post_asia['low'] < asia_low]
    triggers_break = len(break_candidates) > 0
    if not triggers_break:
        continue

    break_idx = break_candidates.index[0]
    break_time = sc.loc[break_idx, 'jst']
    break_jst_min = sc.loc[break_idx, 'jst_min']

    # ── 09:00-09:30 candle ────────────────────────────────────────────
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
    c30_return_pct = (c30_close - c30_open) / c30_open * 100  # negative = bearish
    c30_range_body_ratio = c30_body_pct / c30_range_pct if c30_range_pct > 0 else 0
    if c30_range_pct > 0:
        if c30_bearish:
            c30_upper_wick = (c30_high - c30_open) / (c30_high - c30_low) * 100
            c30_lower_wick = (c30_close - c30_low) / (c30_high - c30_low) * 100
        else:
            c30_upper_wick = (c30_high - c30_close) / (c30_high - c30_low) * 100
            c30_lower_wick = (c30_open - c30_low) / (c30_high - c30_low) * 100
    else:
        c30_upper_wick = c30_lower_wick = 50

    # Price action during 09:00-09:30: lowest point relative to Asia low
    c30_min_vs_asia_low = (c30_low - asia_low) / asia_low * 100

    # ── 07:00-09:00 Asia characteristics ──────────────────────────────
    # Asia range / direction

    # ── Break time relative to 09:30 ──────────────────────────────────
    break_vs_0930 = sc.loc[break_idx, 'jst'] - c30.iloc[-1].jst
    # Did break occur BEFORE 09:30?
    break_before_0930 = break_vs_0930.total_seconds() <= 0

    # ── Post-0930 behavior (for reference) ────────────────────────────
    post_c30 = sc[sc['jst_min_fe'] >= 570]
    sess_close = sc.iloc[-1].close
    sess_low = sc['low'].min()

    # If we short at 09:30 with stop at c30 high
    if c30_bearish:
        entry_p = c30_close
        stop_p = c30_high * 1.001
        # What happens?
        post_c30_data = post_c30.iloc[1:]  # skip the 09:30 candle itself
        if len(post_c30_data) > 0:
            stop_hit = np.any(post_c30_data['high'].values >= stop_p)
            exit_p = stop_p if stop_hit else post_c30_data.iloc[-1].close
            pnl = (entry_p - exit_p) / entry_p * 100
            mfe = (entry_p - post_c30_data['low'].min()) / entry_p * 100
            mae = (post_c30_data['high'].max() - entry_p) / entry_p * 100
        else:
            pnl = mfe = mae = 0
            stop_hit = False
    else:
        pnl = mfe = mae = 0
        stop_hit = False

    rows.append(dict(
        sd=sd, is_wf=is_wf,
        # Asia
        asia_open=asia_open, asia_high=asia_high, asia_low=asia_low, asia_close=asia_close,
        asia_range_pct=round(asia_range,3), asia_direction=asia_direction,
        # Break
        break_jst_min=break_jst_min, break_before_0930=break_before_0930,
        break_time_min_from_09=int((break_jst_min - 540)),
        # 09:00-09:30 candle
        c30_open=c30_open, c30_high=c30_high, c30_low=c30_low, c30_close=c30_close,
        c30_range_pct=round(c30_range_pct,3), c30_body_pct=round(c30_body_pct,3),
        c30_return_pct=round(c30_return_pct,3),
        c30_bearish=c30_bearish,
        c30_range_body_ratio=round(c30_range_body_ratio,2),
        c30_upper_wick_pct=round(c30_upper_wick,1), c30_lower_wick_pct=round(c30_lower_wick,1),
        c30_min_vs_asia_low=round(c30_min_vs_asia_low,3),
        # Full session
        sess_close=sess_close, sess_low=sess_low,
        # Strategy: short at 0930 if bearish, stop at c30 high
        entry_at_0930=entry_p if c30_bearish else None,
        stop_at_0930_high=stop_p if c30_bearish else None,
        pnl_short_stop=round(pnl,2),
        mfe_short=round(mfe,2), mae_short=round(mae,2),
        stop_hit=stop_hit,
        # Absolute session pnl (from 09:00 open to close)
        session_pnl=(sess_close - c30_open) / c30_open * 100,
    ))

df = pd.DataFrame(rows)
print(f'{len(df)} break_2h_low sessions ({df["is_wf"].sum()} WF)')

# ─── Entry criteria search ────────────────────────────────────────────
# For each candidate criterion, compute recall & precision for WF detection

def evaluate_filter(mask, label, wf_mask):
    n = mask.sum()
    if n == 0:
        return
    n_wf = (wf_mask & mask).sum()
    precision = n_wf / n * 100
    recall = n_wf / wf_mask.sum() * 100
    return n, precision, recall, label

wf_mask = df['is_wf']
results = []

# Criterion 1: break before 09:30
for v in [True]:
    m = df['break_before_0930'] == v
    r = evaluate_filter(m, f'break_before_0930={v}', wf_mask)
    if r: results.append(r)

# Criterion 2: break time (min from 09:00)
for t in [0, 5, 10, 15, 20, 30, 45, 60, 90]:
    m = df['break_jst_min'] <= 540 + t
    r = evaluate_filter(m, f'break_by_{t}min', wf_mask)
    if r: results.append(r)

# Criterion 3: Asia range
for p in [0.1, 0.2, 0.3, 0.5, 0.7, 1.0]:
    for direction in ['any', 'bearish', 'bullish']:
        if direction == 'any':
            m = df['asia_range_pct'] >= p
        else:
            m = (df['asia_range_pct'] >= p) & (df['asia_direction'] == direction)
        r = evaluate_filter(m, f'asia_range>={p}_{direction}', wf_mask)
        if r and r[0] >= 10: results.append(r)

# Criterion 4: 09:00-09:30 bearish
m = df['c30_bearish']
r = evaluate_filter(m, 'c30_bearish', wf_mask)
if r: results.append(r)

# Criterion 5: 09:00-09:30 return (how bearish)
for ret_thresh in [-0.05, -0.1, -0.15, -0.2, -0.3]:
    m = df['c30_return_pct'] <= ret_thresh
    r = evaluate_filter(m, f'c30_ret<={ret_thresh}%', wf_mask)
    if r: results.append(r)

# Criterion 6: 09:00-09:30 range
for p in [0.3, 0.5, 0.7, 1.0]:
    m = df['c30_range_pct'] >= p
    r = evaluate_filter(m, f'c30_range>={p}%', wf_mask)
    if r and r[0] >= 5: results.append(r)

# Criterion 7: 09:00-09:30 body/range ratio
for ratio in [0.5, 0.7, 0.8]:
    m = df['c30_range_body_ratio'] >= ratio
    r = evaluate_filter(m, f'c30_body_range>={ratio}', wf_mask)
    if r and r[0] >= 5: results.append(r)

# Criterion 8: c30 low near Asia low (within X%)
for dist in [0.1, 0.2, 0.3, 0.5]:
    m = df['c30_min_vs_asia_low'] <= dist  # c30 low is within dist% of Asia low
    r = evaluate_filter(m, f'c30low_within_{dist}%_asia_low', wf_mask)
    if r and r[0] >= 5: results.append(r)

# Criterion 9: c30 low broke Asia low
m = df['c30_min_vs_asia_low'] < 0
r = evaluate_filter(m, 'c30_broke_asia_low', wf_mask)
if r: results.append(r)

# Criterion 10: Asia was bearish (sold off before Tokyo)
m = df['asia_direction'] == 'bearish'
r = evaluate_filter(m, 'asia_bearish', wf_mask)
if r: results.append(r)

print('\n' + '=' * 100)
print('INDIVIDUAL ENTRY CRITERIA (on break_2h_low universe)')
print('=' * 100)
results.sort(key=lambda x: -x[1])  # sort by trades desc
print(f'{"Criterion":<35s} {"Trades":>8s} {"Prec":>7s} {"Recall":>7s}')
print('-' * 60)
for n, prec, rec, label in results:
    print(f'{label:<35s} {n:>8d} {prec:>6.1f}% {rec:>6.1f}%')

# ─── Strategy: short at 09:30 with stop above 09:30 high ─────────────
# Only sessions with bearish 09:00-09:30
short_df = df[df['c30_bearish']].copy()
wf_short = short_df[short_df['is_wf']]

print('\n' + '=' * 100)
print('SHORT-AT-0930 STRATEGY (bearish candle required)')
print('=' * 100)
print(f'Trades: {len(short_df)} ({len(wf_short)} WF, {len(short_df)-len(wf_short)} non-WF)')
print(f'WF recall: {len(wf_short)}/{df["is_wf"].sum()} = {len(wf_short)/df["is_wf"].sum()*100:.1f}%')
print(f'Precision: {len(wf_short)}/{len(short_df)} = {len(wf_short)/len(short_df)*100:.1f}%')
print(f'Avg PnL (WF): {wf_short["pnl_short_stop"].mean():+.3f}%')
print(f'Avg PnL (non-WF): {short_df[~short_df["is_wf"]]["pnl_short_stop"].mean():+.3f}%')
print(f'Avg PnL (all): {short_df["pnl_short_stop"].mean():+.3f}%')
print(f'WR (all): {(short_df["pnl_short_stop"]>0).mean()*100:.1f}%')
print(f'WR (WF): {(wf_short["pnl_short_stop"]>0).mean()*100:.1f}%')
print(f'Stop hit rate: {short_df["stop_hit"].mean()*100:.1f}%')

# ─── Stop optimization ─────────────────────────────────────────────────
print('\n' + '=' * 100)
print('STOP OPTIMIZATION (from 09:30 entry)')
print('=' * 100)

# Test different stop levels above 09:30 high
for stop_mult in [1.0, 1.001, 1.002, 1.003, 1.005, 1.01]:
    sl_prices = short_df['c30_high'].values * stop_mult
    all_pnls = []
    for i, (_, row) in enumerate(short_df.iterrows()):
        sc = sessions.get(row['sd'])
        if sc is None: continue
        post = sc[sc['jst_min_fe'] >= 570].iloc[1:]
        if len(post) == 0: continue
        entry_p = row['c30_close']
        stop_p = row['c30_high'] * stop_mult
        stop_hit = np.any(post['high'].values >= stop_p)
        if stop_hit:
            all_pnls.append(-(stop_p - entry_p) / entry_p * 100)
        else:
            all_pnls.append((entry_p - post.iloc[-1].close) / entry_p * 100)
    if len(all_pnls) == 0: continue
    pnl_arr = np.array(all_pnls)
    wr = (pnl_arr > 0).mean() * 100
    avg = pnl_arr.mean()
    total = pnl_arr.sum()
    # Split WF vs non-WF
    wf_pnls = [pnl_arr[i] for i in range(len(short_df)) if short_df.iloc[i]['is_wf']]
    nwf_pnls = [pnl_arr[i] for i in range(len(short_df)) if not short_df.iloc[i]['is_wf']]
    print(f'  stop = c30_high × {stop_mult:<5}  trades={len(pnl_arr):>4d}  WR={wr:>5.1f}%  avg={avg:+.3f}%  tot={total:+.1f}%  '
          f'WF_avg={np.mean(wf_pnls):+.3f}%  nWF_avg={np.mean(nwf_pnls):+.3f}%')

# ─── Combined: entry criteria + short-at-0930 ─────────────────────────
print('\n' + '=' * 100)
print('FILTER COMBOS: entry criteria ON TOP OF bearish 09:00-09:30')
print('=' * 100)

# Try the criteria that had best standalone precision
combos = [
    ('asia bearish', short_df['asia_direction'] == 'bearish'),
    ('asia bearish + range>=0.5', (short_df['asia_direction'] == 'bearish') & (short_df['asia_range_pct'] >= 0.5)),
    ('asia bearish + range>=0.7', (short_df['asia_direction'] == 'bearish') & (short_df['asia_range_pct'] >= 0.7)),
    ('c30_ret <= -0.3%', short_df['c30_return_pct'] <= -0.3),
    ('c30_ret <= -0.2%', short_df['c30_return_pct'] <= -0.2),
    ('c30_body_range >= 0.8', short_df['c30_range_body_ratio'] >= 0.8),
    ('c30_body_range >= 0.7', short_df['c30_range_body_ratio'] >= 0.7),
    ('c30_range >= 1.0%', short_df['c30_range_pct'] >= 1.0),
    ('c30_range >= 0.7%', short_df['c30_range_pct'] >= 0.7),
    ('break_before_0930=False', ~short_df['break_before_0930']),
    ('c30upperwick < 30%', short_df['c30_upper_wick_pct'] < 30),
    ('c30upperwick < 20%', short_df['c30_upper_wick_pct'] < 20),
    ('c30lowerwick < 20%', short_df['c30_lower_wick_pct'] < 20),
    ('c30lowerwick < 10%', short_df['c30_lower_wick_pct'] < 10),
]

for label, mask in combos:
    n = mask.sum()
    if n < 5: continue
    wf_n = (mask & short_df['is_wf']).sum()
    precision = wf_n / n * 100
    recall = wf_n / df['is_wf'].sum() * 100
    avg_pnl = short_df.loc[mask, 'pnl_short_stop'].mean()
    wr = (short_df.loc[mask, 'pnl_short_stop'] > 0).mean() * 100
    print(f'  {label:<35s}  T={n:>4d}  P={precision:>5.1f}%  R={recall:>5.1f}%  WR={wr:>5.1f}%  avg={avg_pnl:+.3f}%')

# ─── Save ──────────────────────────────────────────────────────────────
df.to_csv(OUT / 'jp225_c0930_v2_analysis.csv', index=False)
print(f'\nSaved. {time.time()-t0:.1f}s')
