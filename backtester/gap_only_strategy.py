"""
Gap-only strategy: enter short at 09:00 JST based on gap from prev close.

Constraint: NO data available between 06:01-09:00 JST.
Only know: prev session close (06:00 JST) and current 09:00 open.

Find: characteristics at 09:00 that predict continuation lower to 06:00.
Goal: >60% precision + high risk/reward.

Session: 09:00 JST → 06:00 JST next day (21 hours max hold)
Entry: at 09:00 JST open (or within first few minutes)
Exit: at 06:00 JST next day
Direction: short (looking for waterfall days = selloffs)

Gap = (09:00_open - prev_close) / prev_close * 100
"""

import pandas as pd, numpy as np, time
from pathlib import Path
from datetime import timedelta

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

# ─── Compute per-session data ────────────────────────────────────────
# We need: prev session close (06:00), 09:00 open, and 09:00→06:00 return

# Get the last 1-min bar of each session (at/near 06:00 JST)
# Session close is the last bar where jst_hour < 7 (06:00-06:59 range)
session_closes = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst')
    if len(grp) == 0: continue
    # The last bar of the session (close is at 06:00-06:59 next day)
    last_bar = grp.iloc[-1]
    session_closes[sd] = last_bar.close

# Also get the first bar at 09:00 JST for each session
session_opens_9 = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst')
    at9 = grp[(grp['jst_hour'] == 9) & (grp['jst_min'] == 0)]
    if len(at9) > 0:
        session_opens_9[sd] = at9.iloc[0].open

# Build session list
sessions = []
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst')
    if len(grp) < 100:
        continue

    # 09:00 JST open
    at9 = grp[grp['jst_min'] == 540]
    if len(at9) == 0:
        continue
    open9 = at9.iloc[0].open
    high9 = at9['high'].max()  # the 09:00 candle high
    low9 = at9['low'].min()     # the 09:00 candle low
    close9 = at9.iloc[-1].close

    # First 5 min candle (09:00-09:05)
    c5 = grp[(grp['jst_min'] >= 540) & (grp['jst_min'] < 545)]
    c5_open = c5.iloc[0].open if len(c5) > 0 else open9
    c5_close = c5.iloc[-1].close if len(c5) > 0 else open9
    c5_bearish = c5_close < c5_open

    # First 15 min (09:00-09:15)
    c15 = grp[(grp['jst_min'] >= 540) & (grp['jst_min'] < 555)]
    c15_low = c15['low'].min() if len(c15) > 0 else open9
    c15_high = c15['high'].max() if len(c15) > 0 else open9
    c15_close = c15.iloc[-1].close if len(c15) > 0 else open9
    c15_range = (c15_high - c15_low) / open9 * 100

    # First 30 min (09:00-09:30)
    c30 = grp[(grp['jst_min'] >= 540) & (grp['jst_min'] < 570)]
    c30_low = c30['low'].min() if len(c30) > 0 else open9
    c30_high = c30['high'].max() if len(c30) > 0 else open9
    c30_close = c30.iloc[-1].close if len(c30) > 0 else open9
    c30_bearish = c30_close < open9

    # Previous session close at 06:00
    prev_sd = sd - timedelta(days=1)
    # Need to find the session_date that is the previous trading day
    # Actually, let's find it iteratively
    prev_close = None
    for lookback in range(1, 10):
        test_sd = sd - timedelta(days=lookback)
        if test_sd in session_closes:
            prev_close = session_closes[test_sd]
            break

    if prev_close is None:
        continue

    # Gap from prev close to 09:00 open
    gap_pct = (open9 - prev_close) / prev_close * 100

    # Full session data (09:00 to 06:00 next day)
    # Find the last bar of this session
    last_bar = grp.iloc[-1]
    sess_close_from9 = last_bar.close
    sess_return_from9 = (sess_close_from9 - open9) / open9 * 100  # short's PnL
    sess_high_from9 = grp['high'].max()
    sess_low_from9 = grp['low'].min()

    # Did the day sell off from 09:00? (our definition of "waterfall" for this scenario)
    sold_off = sess_return_from9 < -1.0  # -1% from 09:00 entry

    # Also classify by the original WF definition
    sess_open = grp.iloc[0].open
    sess_return_full = (sess_close_from9 - sess_open) / sess_open * 100

    sessions.append(dict(
        sd=sd, prev_close=prev_close, open9=open9,
        gap_pct=round(gap_pct, 3),
        c5_bearish=c5_bearish, c15_range=round(c15_range, 3),
        c15_low=c15_low, c15_high=c15_high, c15_close=c15_close,
        c30_low=c30_low, c30_high=c30_high, c30_close=c30_close,
        c30_bearish=c30_bearish,
        sess_return_from9=round(sess_return_from9, 2),
        sess_high_from9=sess_high_from9, sess_low_from9=sess_low_from9,
        sess_close_from9=sess_close_from9,
        sold_off=sold_off,
        sess_return_full=round(sess_return_full, 2),
        # Max adverse excursion from 09:00 (our risk if we don't stop)
        mae=(sess_high_from9 - open9) / open9 * 100,
        mfe=(open9 - sess_low_from9) / open9 * 100,
    ))

df = pd.DataFrame(sessions)
print(f'Built {len(df)} sessions with gap data', flush=True)

# ─── 1. GAP DISTRIBUTION ──────────────────────────────────────────────
print('\n' + '=' * 80)
print('GAP DISTRIBUTION')
print('=' * 80)
for thresh in [-1.5, -1.0, -0.5, -0.3, 0, 0.3, 0.5, 1.0]:
    sub = df[df['gap_pct'] <= thresh] if thresh < 0 else df[df['gap_pct'] >= thresh]
    if len(sub) < 3: continue
    selloff_pct = sub['sold_off'].mean() * 100
    avg_ret = sub['sess_return_from9'].mean()
    print(f'  gap {"<=" if thresh < 0 else ">="} {thresh:+.1f}%: {len(sub):>4d} ses  '
          f'selloff={selloff_pct:>5.1f}%  avg_ret={avg_ret:>+6.2f}%')

# ─── 2. CHARACTERISTIC ANALYSIS ────────────────────────────────────────
print('\n' + '=' * 80)
print('CHARACTERISTICS: SELLOFF vs NON-SELLOFF days')
print('(selloff = return from 09:00 to 06:00 < -1%)')
print('=' * 80)

selloff = df[df['sold_off']]
nonselloff = df[~df['sold_off']]

for col in ['gap_pct', 'c15_range']:
    so_v = selloff[col]
    nso_v = nonselloff[col]
    es = (so_v.mean() - nso_v.mean()) / np.sqrt((so_v.std()**2 + nso_v.std()**2)/2) if so_v.std() > 0 and nso_v.std() > 0 else 0
    print(f'\n{col}:')
    print(f'  selloff:     mean={so_v.mean():.3f} median={so_v.median():.3f} std={so_v.std():.3f}')
    print(f'  non-selloff: mean={nso_v.mean():.3f} median={nso_v.median():.3f} std={nso_v.std():.3f}')
    print(f'  effect size: {es:.3f}')

# 09:00 candle direction
for mask_name, col in [('c30_bearish', 'c30_bearish'), ('c5_bearish', 'c5_bearish')]:
    so_bear = selloff[col].mean() * 100 if col in selloff else 0
    nso_bear = nonselloff[col].mean() * 100 if col in nonselloff else 0
    print(f'\n{col}:')
    print(f'  selloff: {so_bear:.1f}%  non-selloff: {nso_bear:.1f}%')

# ─── 3. ENTRY CRITERIA SCAN ───────────────────────────────────────────
print('\n' + '=' * 80)
print('ENTRY CRITERIA SCAN (short at 09:00, hold to 06:00)')
print('=' * 80)

criteria = []

# Gap-based
for thresh in [-0.1, -0.2, -0.3, -0.5, -0.7, -1.0, -1.5]:
    m = df['gap_pct'] <= thresh
    label = f'gap <= {thresh:.1f}%'
    criteria.append((label, m))

for thresh in [0.1, 0.2, 0.3, 0.5, 0.7, 1.0, 1.5]:
    m = df['gap_pct'] >= thresh
    label = f'gap >= {thresh:.1f}%'
    criteria.append((label, m))

# Gap magnitude (absolute)
for thresh in [0.3, 0.5, 0.7, 1.0, 1.5, 2.0]:
    m = abs(df['gap_pct']) >= thresh
    label = f'|gap| >= {thresh:.1f}%'
    criteria.append((label, m))

# First 5-min bearish
m = df['c5_bearish']
criteria.append(('c5_bearish', m))

# First 30-min bearish
m = df['c30_bearish']
criteria.append(('c30_bearish', m))

# Gap + early weakness
for gap_thresh in [0.3, 0.5]:
    m = (df['gap_pct'] >= gap_thresh) & (df['c30_bearish'])
    label = f'gap >= {gap_thresh:.1f}% AND c30_bearish'
    criteria.append((label, m))

for gap_thresh in [-0.3, -0.5]:
    m = (df['gap_pct'] <= gap_thresh) & (df['c30_bearish'])
    label = f'gap <= {gap_thresh:.1f}% AND c30_bearish'
    criteria.append((label, m))

# Gap UP + early range (volatile opens)
for gr in [0.3, 0.5]:
    for rng in [0.3, 0.5, 0.7]:
        m = (df['gap_pct'] >= gr) & (df['c15_range'] >= rng)
        label = f'gap>={gr:.1f}% + c15_range>={rng:.1f}%'
        criteria.append((label, m))

# 09:00-09:15 range (volatility)
for rng in [0.3, 0.5, 0.7, 1.0]:
    m = df['c15_range'] >= rng
    label = f'c15_range >= {rng:.1f}%'
    criteria.append((label, m))

# Combination: gap UP + bearish 30-min
m = (df['gap_pct'] >= 0.3) & df['c30_bearish'] & (df['c15_range'] >= 0.3)
criteria.append(('gap>=0.3% + c30_bearish + range>=0.3%', m))

# Week waterfall days only
from datetime import datetime
df['dow'] = pd.to_datetime([str(sd) for sd in df['sd']]).dayofweek
for dow in [0, 1, 2, 3, 4]:
    m = df['dow'] >= dow  # Mon-Fri, >= Monday, etc.
    # Not useful alone

# Gap UP shorting: the "gap up then reversal" trade
# Most intuitive: when market opens higher but then sells off
for gap_t in [0.2, 0.3, 0.5]:
    for rng_t in [0.3, 0.5]:
        m = (df['gap_pct'] >= gap_t) & (df['c30_bearish']) & (df['c15_range'] >= rng_t)
        criteria.append((f'gap_up{gap_t:.0f}_bearish_range{rng_t:.0f}', m))

# Also try: gap UP only (regardless of direction after open)
for gap_t in [0.3, 0.5, 0.7, 1.0, 1.5]:
    m = df['gap_pct'] >= gap_t
    n = m.sum()
    if n < 5: continue
    sub = df[m]
    selloff_pct = sub['sold_off'].mean() * 100
    avg_ret = sub['sess_return_from9'].mean()
    wr = (sub['sess_return_from9'] < 0).mean() * 100  # short would be profitable
    print(f'  gap >= {gap_t:+.1f}% (short):  T={n:>4d}  selloff={selloff_pct:>5.1f}%  '
          f'short_WR={wr:>5.1f}%  avg_short_return={avg_ret:>+6.2f}%')

print()
for label, mask in criteria:
    n = mask.sum()
    if n < 5: continue
    sub = df[mask]
    selloff_pct = sub['sold_off'].mean() * 100
    avg_ret = sub['sess_return_from9'].mean()
    wr_short = (sub['sess_return_from9'] < 0).mean() * 100
    tot = sub['sess_return_from9'].sum()
    print(f'  {label:<40s}: T={n:>4d}  selloff={selloff_pct:>5.1f}%  '
          f'WR={wr_short:>5.1f}%  avg={avg_ret:>+6.2f}%  tot={tot:>+7.1f}%')

# ─── 4. BEST COMBO: BREAKDOWN ─────────────────────────────────────────
print('\n' + '=' * 80)
print('BEST COMBO: gap >= 0.5% + bearish 09:00-09:30 + c15_range >= 0.3%')
print('=' * 80)
best_mask = (df['gap_pct'] >= 0.5) & df['c30_bearish'] & (df['c15_range'] >= 0.3)
best = df[best_mask]
if len(best) >= 5:
    wf_best = best[best['sold_off']]
    nwf_best = best[~best['sold_off']]
    print(f'  Total:    T={len(best):>4d}  WR={(best["sess_return_from9"]<0).mean()*100:.1f}%  '
          f'avg={best["sess_return_from9"].mean():+.2f}%  tot={best["sess_return_from9"].sum():+.1f}%')
    print(f'  Selloff:  T={len(wf_best):>4d}  avg={wf_best["sess_return_from9"].mean():+.2f}%')
    print(f'  Non-so:   T={len(nwf_best):>4d}  avg={nwf_best["sess_return_from9"].mean():+.2f}%')
    print(f'  Avg gap:  {best["gap_pct"].mean():.2f}%')
    # Year-by-year
    best['year'] = pd.to_datetime([str(sd) for sd in best['sd']]).year
    print('\n  Year breakdown:')
    for yr, grp in best.groupby('year'):
        grp_wr = (grp['sess_return_from9'] < 0).mean() * 100
        grp_avg = grp['sess_return_from9'].mean()
        print(f'    {yr}: T={len(grp):>3d}  WR={grp_wr:>5.1f}%  avg={grp_avg:>+6.2f}%')

# ─── 5. ADD STOP LOSS ANALYSIS ─────────────────────────────────────────
print('\n' + '=' * 80)
print('STOP LOSS OPTIMIZATION (best combo: gap>=0.5% + bearish + range>=0.3%)')
print('=' * 80)
# With data only from 09:00, we can use:
# Stop A: above 09:00-09:30 high (first 30min range)
# Stop B: above 09:00-09:15 high (first 15min)
# Stop C: above 09:00 candle high

for stop_pct in [0.3, 0.5, 0.7, 1.0, 1.5, 2.0, 3.0]:
    # Stop = entry_price * (1 + stop_pct / 100)
    # For each trade, was the MAE > stop?
    hit = best['mae'] >= stop_pct
    hit_rate = hit.mean() * 100
    # PnL with stop = if stopped, pnl = -stop_pct; else full pnl
    pnl_with_stop = best['sess_return_from9'].copy()
    pnl_with_stop[hit] = -stop_pct
    wr = (pnl_with_stop < 0).mean() * 100
    avg = pnl_with_stop.mean()
    tot = pnl_with_stop.sum()
    print(f'  stop={stop_pct:.1f}%:  stop%={hit_rate:.0f}%  WR={wr:>5.1f}%  avg={avg:>+6.3f}%  tot={tot:>+7.1f}%')

# ─── 6. ALL COMBOS: GAP UP ENTRY ───────────────────────────────────────
print('\n' + '=' * 80)
print('ALL GAP-UP SHORT COMBOS (sorted by win rate, min 5 trades)')
print('=' * 80)
results = []
for gap_t in [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.7, 1.0]:
    for bear in [True, False]:
        for rng_t in [0, 0.2, 0.3, 0.5]:
            m = df['gap_pct'] >= gap_t
            if bear:
                m = m & df['c30_bearish']
            if rng_t > 0:
                m = m & (df['c15_range'] >= rng_t)
            n = m.sum()
            if n < 5: continue
            sub = df[m]
            wr = (sub['sess_return_from9'] < 0).mean() * 100
            avg = sub['sess_return_from9'].mean()
            tot = sub['sess_return_from9'].sum()
            results.append((wr, n, avg, tot, f'gap>={gap_t:.1f}% bear={bear} range>={rng_t:.1f}%'))

results.sort(key=lambda x: -x[0])
for wr, n, avg, tot, label in results[:20]:
    print(f'  {label:<50s}  T={n:>4d}  WR={wr:>5.1f}%  avg={avg:>+6.2f}%  tot={tot:>+7.1f}%')

# ─── 7. ALL COMBOS: GAP DOWN ENTRY ─────────────────────────────────────
print('\n' + '=' * 80)
print('ALL GAP-DOWN SHORT COMBOS (short at open, hold for continuation)')
print('=' * 80)
results2 = []
for gap_t in [-0.1, -0.2, -0.3, -0.4, -0.5, -0.7, -1.0, -1.5]:
    for bear in [True, False]:
        for rng_t in [0, 0.2, 0.3, 0.5]:
            m = df['gap_pct'] <= gap_t
            if bear:
                m = m & df['c30_bearish']
            if rng_t > 0:
                m = m & (df['c15_range'] >= rng_t)
            n = m.sum()
            if n < 5: continue
            sub = df[m]
            wr = (sub['sess_return_from9'] < 0).mean() * 100
            avg = sub['sess_return_from9'].mean()
            tot = sub['sess_return_from9'].sum()
            results2.append((wr, n, avg, tot, f'gap<={gap_t:.1f}% bear={bear} range>={rng_t:.1f}%'))

results2.sort(key=lambda x: -x[0])
for wr, n, avg, tot, label in results2[:20]:
    print(f'  {label:<50s}  T={n:>4d}  WR={wr:>5.1f}%  avg={avg:>+6.2f}%  tot={tot:>+7.1f}%')

# ─── 8. SAVE ───────────────────────────────────────────────────────────
df.to_csv(OUT / 'jp225_gap_only_strategy.csv', index=False)
print(f'\nSaved. {time.time()-t0:.1f}s', flush=True)
