"""
Gap from 15:00 JST (prev day close) to 09:00 JST (today open).
No data between 15:01-09:00 (overnight session is black box).
Enter short at 09:00, hold to 06:00 next day.

Prev close: price at 15:00 JST on previous calendar day
09:00 open: price at 09:00 JST today
Gap = (09:00_open - prev_15_close) / prev_15_close * 100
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
print(f'  {len(data):,} rows', flush=True)

# ─── Get 15:00 JST close prices (for each trading day) ────────────────
close_at_15 = {}
for dt, grp in data.groupby('jst_date'):
    at15 = grp[grp['jst_min'] == 900]  # 15*60 = 900 = 15:00 JST
    if len(at15) > 0:
        close_at_15[dt] = at15.iloc[0].close

# ─── Sessions ──────────────────────────────────────────────────────────
# Session: 07:00-06:59 JST. 09:00 is within the session.
# Prev date's 15:00 is in the PREVIOUS session.
# But we compute by calendar date for simplicity.

T09 = 540  # 9*60

rows = []
for sd, grp in data.groupby('jst_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    if len(grp) < 50:
        continue

    # 09:00 open today
    at9 = grp[grp['jst_min'] == 540]  # 9*60 = 540 = 09:00 JST
    if len(at9) == 0:
        continue
    open9 = at9.iloc[0].open
    close9 = at9.iloc[-1].close

    # 09:00 candle range
    c_9 = grp[(grp['jst_min'] >= 540) & (grp['jst_min'] < 541)]
    c9_high = c_9['high'].max() if len(c_9) > 0 else open9
    c9_low = c_9['low'].min() if len(c_9) > 0 else open9

    # First 5 min (09:00-09:05)
    c5 = grp[(grp['jst_min'] >= 540) & (grp['jst_min'] < 545)]
    c5_bearish = (c5.iloc[-1].close < c5.iloc[0].open) if len(c5) > 0 else None

    # First 15 min (09:00-09:15)
    c15 = grp[(grp['jst_min'] >= 540) & (grp['jst_min'] < 555)]
    c15_range = (c15['high'].max() - c15['low'].min()) / open9 * 100 if len(c15) > 0 else 0
    c15_close = c15.iloc[-1].close if len(c15) > 0 else open9
    c15_bearish = c15_close < open9

    # First 30 min (09:00-09:30)
    c30 = grp[(grp['jst_min'] >= 540) & (grp['jst_min'] < 570)]
    c30_high = c30['high'].max() if len(c30) > 0 else open9
    c30_low = c30['low'].min() if len(c30) > 0 else open9
    c30_close = c30.iloc[-1].close if len(c30) > 0 else open9
    c30_bearish = c30_close < open9
    c30_range = (c30_high - c30_low) / open9 * 100

    # Prev day's 15:00 close
    prev_sd = sd - timedelta(days=1)
    prev_close = None
    for lookback in range(1, 10):
        test_sd = sd - timedelta(days=lookback)
        if test_sd in close_at_15:
            prev_close = close_at_15[test_sd]
            break

    if prev_close is None:
        continue

    # Gap from prev 15:00 close to today's 09:00 open
    gap_pct = (open9 - prev_close) / prev_close * 100

    # Where does today's 09:00 open sit relative to prev Friday/Thursday?
    gap_is_up = gap_pct > 0

    # Full session return from 09:00 to 06:00 next day
    # Find last bar of this session (before 07:00 JST next day)
    # The session is 07:00-06:59. So the last bar on this calendar date
    # is at 06:59 JST next day. We need data from the next calendar date.
    next_day_data = data[data['jst_date'] == sd + timedelta(days=1)]
    next_day_before7 = next_day_data[next_day_data['jst_hour'] < 7]
    if len(next_day_before7) > 0:
        sess_close = next_day_before7.iloc[-1].close
    else:
        sess_close = grp.iloc[-1].close  # fallback

    sess_return = (sess_close - open9) / open9 * 100
    sold_off = sess_return < -1.0

    # Session high/low from 09:00 to 06:00
    # Combine today's data from 09:00 onwards with tomorrow's data before 07:00
    today_from9 = grp[grp['jst_min'] >= 540]
    tomorrow = data[data['jst_date'] == sd + timedelta(days=1)]
    tomorrow_before7 = tomorrow[tomorrow['jst_hour'] < 7] if len(tomorrow) > 0 else pd.DataFrame()
    if len(tomorrow_before7) > 0:
        full_window = pd.concat([today_from9, tomorrow_before7])
    else:
        full_window = today_from9

    sess_high = full_window['high'].max()
    sess_low = full_window['low'].min()
    mae = (sess_high - open9) / open9 * 100  # max adverse excursion
    mfe = (open9 - sess_low) / open9 * 100   # max favorable excursion

    # Also compute 15m EMA position (first 5 candles after 09:00)
    # Build 15m candles from 09:00
    post9 = grp[grp['jst_min'] >= 540].copy()
    post9['15m_key'] = post9['jst'].dt.floor('15min')
    c15_bars = post9.groupby('15m_key').agg(
        close=('close','last'), open=('open','first'),
    ).reset_index()
    if len(c15_bars) >= 6:
        c15_bars['ema10'] = c15_bars['close'].ewm(span=10, adjust=False).mean()
        c15_bars['below_ema'] = c15_bars['close'] < c15_bars['ema10']
        first5 = c15_bars.head(5)
        ema5_5of5 = first5['below_ema'].all()
    else:
        ema5_5of5 = False

    rows.append(dict(
        sd=sd, prev_close=prev_close, open9=open9,
        gap_pct=round(gap_pct, 3), gap_is_up=gap_is_up,
        c5_bearish=c5_bearish, c15_bearish=c15_bearish,
        c15_range=round(c15_range, 3),
        c30_bearish=c30_bearish, c30_range=round(c30_range, 3),
        c30_high=c30_high, c30_low=c30_low,
        sess_return=round(sess_return, 2),
        sold_off=sold_off,
        mae=round(mae, 2), mfe=round(mfe, 2),
        ema5_5of5=bool(ema5_5of5),
    ))

df = pd.DataFrame(rows)
print(f'{len(df)} sessions with 15:00-09:00 gap data', flush=True)

# ─── GAP DISTRIBUTION ──────────────────────────────────────────────────
print('\n' + '=' * 80)
print('15:00-09:00 OVERNIGHT GAP DISTRIBUTION')
print('=' * 80)
selloff_total = df['sold_off'].sum()
print(f'Base selloff rate (return 09:00-06:00 < -1%): {selloff_total}/{len(df)} = {selloff_total/len(df)*100:.1f}%')

print('\nGap buckets:')
for thresh in [-2.0, -1.5, -1.0, -0.5, 0, 0.5, 1.0, 1.5, 2.0]:
    if thresh < 0:
        sub = df[df['gap_pct'] <= thresh]
    else:
        sub = df[df['gap_pct'] >= thresh]
    if len(sub) < 3: continue
    so = sub['sold_off'].sum()
    avg_ret = sub['sess_return'].mean()
    print(f'  gap {"<=" if thresh < 0 else ">="} {thresh:+.1f}%: {len(sub):>4d} ses  '
          f'selloff={so:>3d}({so/len(sub)*100:.0f}%)  avg_ret={avg_ret:>+6.2f}%')

# ─── CHARACTERISTICS ──────────────────────────────────────────────────
selloff = df[df['sold_off']]
nonselloff = df[~df['sold_off']]
print('\n' + '=' * 80)
print('CHARACTERISTICS: GAP + EARLY 09:00 ACTION')
print('=' * 80)
for col in ['gap_pct', 'c15_range', 'c30_range']:
    so_v = selloff[col]
    nso_v = nonselloff[col]
    es = (so_v.mean() - nso_v.mean()) / np.sqrt((so_v.std()**2 + nso_v.std()**2)/2)
    print(f'\n{col}:  ES={es:.3f}')
    print(f'  selloff:     mean={so_v.mean():.3f} median={so_v.median():.3f}')
    print(f'  non-selloff: mean={nso_v.mean():.3f} median={nso_v.median():.3f}')

for col in ['c5_bearish', 'c15_bearish', 'c30_bearish', 'ema5_5of5']:
    so_pct = selloff[col].mean() * 100
    nso_pct = nonselloff[col].mean() * 100
    print(f'\n{col}:')
    print(f'  selloff: {so_pct:.1f}%  non-selloff: {nso_pct:.1f}%')

# ─── ENTRY CRITERIA SCAN ──────────────────────────────────────────────
print('\n' + '=' * 80)
print('ENTRY CRITERIA: short at 09:00, hold to 06:00')
print('(sorted by win rate, min 5 trades)')
print('=' * 80)

results = []
# Gap-based (both directions)
for gt in [0.1, 0.2, 0.3, 0.5, 0.7, 1.0, 1.5, 2.0]:
    m = df['gap_pct'] >= gt
    n = m.sum()
    if n < 3: continue
    sub = df[m]
    wr = (sub['sess_return'] < 0).mean() * 100
    avg = sub['sess_return'].mean()
    tot = sub['sess_return'].sum()
    results.append((wr, n, avg, tot, 'short', f'gap>={gt:.1f}%'))
    
    # With bearish first 30
    m2 = m & df['c30_bearish']
    n2 = m2.sum()
    if n2 >= 3:
        sub2 = df[m2]
        wr2 = (sub2['sess_return'] < 0).mean() * 100
        avg2 = sub2['sess_return'].mean()
        tot2 = sub2['sess_return'].sum()
        results.append((wr2, n2, avg2, tot2, 'short', f'gap>={gt:.1f}% + bear30'))

for gt in [0.1, 0.2, 0.3, 0.5, 0.7, 1.0, 1.5, 2.0]:
    m = df['gap_pct'] <= -gt
    n = m.sum()
    if n < 3: continue
    sub = df[m]
    wr = (sub['sess_return'] < 0).mean() * 100
    avg = sub['sess_return'].mean()
    tot = sub['sess_return'].sum()
    results.append((wr, n, avg, tot, 'short', f'gap<={-gt:.1f}%'))
    
    m2 = m & df['c30_bearish']
    n2 = m2.sum()
    if n2 >= 3:
        sub2 = df[m2]
        wr2 = (sub2['sess_return'] < 0).mean() * 100
        avg2 = sub2['sess_return'].mean()
        tot2 = sub2['sess_return'].sum()
        results.append((wr2, n2, avg2, tot2, 'short', f'gap<={-gt:.1f}% + bear30'))

# Gap magnitude (abs)
for gt in [0.3, 0.5, 0.7, 1.0, 1.5, 2.0]:
    for bear in [None, 'c30_bearish', 'c15_bearish']:
        m = abs(df['gap_pct']) >= gt
        if bear is not None:
            m = m & df[bear]
        n = m.sum()
        if n < 5: continue
        sub = df[m]
        wr = (sub['sess_return'] < 0).mean() * 100
        avg = sub['sess_return'].mean()
        tot = sub['sess_return'].sum()
        label = f'|gap|>={gt:.1f}%'
        if bear: label += f' + {bear}'
        results.append((wr, n, avg, tot, 'short', label))

# EMA filter combos
for bear in [None, 'c30_bearish', 'c15_bearish']:
    m = df['ema5_5of5']
    if bear: m = m & df[bear]
    n = m.sum()
    if n < 5: continue
    sub = df[m]
    wr = (sub['sess_return'] < 0).mean() * 100
    avg = sub['sess_return'].mean()
    tot = sub['sess_return'].sum()
    label = f'ema5_5of5'
    if bear: label += f' + {bear}'
    results.append((wr, n, avg, tot, 'short', label))

# Gap UP + EMA
for gt in [0.1, 0.2, 0.3, 0.5]:
    m = (df['gap_pct'] >= gt) & df['ema5_5of5']
    n = m.sum()
    if n < 5: continue
    sub = df[m]
    wr = (sub['sess_return'] < 0).mean() * 100
    avg = sub['sess_return'].mean()
    tot = sub['sess_return'].sum()
    results.append((wr, n, avg, tot, 'short', f'gap>={gt:.1f}% + ema5_5of5'))

results.sort(key=lambda x: -x[0])
for wr, n, avg, tot, direction, label in results:
    print(f'  {label:<40s}  T={n:>4d}  WR={wr:>5.1f}%  avg={avg:>+6.3f}%  tot={tot:>+7.1f}%')

# ─── BEST COMBO BREAKDOWN ──────────────────────────────────────────────
print('\n' + '=' * 80)
print('BEST COMBO: gap>=0.5% + ema5_5of5')
print('=' * 80)
best_mask = (df['gap_pct'] >= 0.5) & df['ema5_5of5']
best = df[best_mask]
if len(best) >= 5:
    wf = best[best['sold_off']]
    nwf = best[~best['sold_off']]
    print(f'  Total:    T={len(best):>4d}  WR={(best["sess_return"]<0).mean()*100:.1f}%  '
          f'avg={best["sess_return"].mean():+.3f}%  tot={best["sess_return"].sum():+.1f}%')
    print(f'  Selloff:  T={len(wf):>3d}({len(wf)/len(best)*100:.0f}%)  avg={wf["sess_return"].mean():+.2f}%')
    print(f'  Non-so:   T={len(nwf):>3d}  avg={nwf["sess_return"].mean():+.3f}%')
    best['year'] = pd.to_datetime([str(s) for s in best['sd']]).year
    print('  Year breakdown:')
    for yr, grp in best.groupby('year'):
        grp_wr = (grp['sess_return'] < 0).mean() * 100
        grp_avg = grp['sess_return'].mean()
        grp_tot = grp['sess_return'].sum()
        print(f'    {yr}: T={len(grp):>3d}  WR={grp_wr:>5.1f}%  avg={grp_avg:>+7.3f}%  tot={grp_tot:>+7.1f}%')

# ─── STOP ANALYSIS ─────────────────────────────────────────────────────
print('\n' + '=' * 80)
print('STOP ANALYSIS (best combo: gap>=0.5% + ema5_5of5)')
print('=' * 80)
for stop_pct in [0.3, 0.5, 0.7, 1.0, 1.5, 2.0, 3.0]:
    hit = best['mae'] >= stop_pct
    hit_rate = hit.mean() * 100
    pnl = best['sess_return'].copy()
    pnl[hit] = -stop_pct
    wr = (pnl < 0).mean() * 100
    avg = pnl.mean()
    tot = pnl.sum()
    print(f'  stop={stop_pct:.1f}%:  stop%={hit_rate:.0f}%  WR={wr:>5.1f}%  avg={avg:>+6.3f}%  tot={tot:>+7.1f}%')

# ─── SAVE ──────────────────────────────────────────────────────────────
df.to_csv(OUT / 'jp225_gap_15to9_strategy.csv', index=False)
print(f'\nSaved. {time.time()-t0:.1f}s')
