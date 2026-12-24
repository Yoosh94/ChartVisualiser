"""
Backtest: retracement + FVG entry after break_2h_low.

Thesis:
  Instead of shorting at the break of Asia low, wait for:
  1. The break to occur (trigger)
  2. An impulse move down after the break
  3. A 50% retracement of that impulse
  4. A bearish Fair Value Gap (FVG) in the impulse
  → Enter short at the retracement with stop above the impulse high.

Key concepts:
  - Impulse: from break to first multi-bar low (no new low for N bars)
  - 50% retracement zone: 38.2%-61.8% of the impulse
  - Bearish FVG: 3 consecutive candles where candle1.low > candle3.high
  - Stop: above the Asia high, or above retracement high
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

# ─── Build 5-min candles ──────────────────────────────────────────────
data['5min_key'] = data['jst'].dt.floor('5min')
c5 = data.groupby(['session_date','5min_key']).agg(
    time=('time','first'),
    jst=('jst','first'),
    open=('open','first'),
    high=('high','max'),
    low=('low','min'),
    close=('close','last'),
    volume=('volume','sum'),
).reset_index()
c5['jst_min'] = c5['jst'].dt.hour * 60 + c5['jst'].dt.minute
c5 = c5.sort_values('jst').reset_index(drop=True)
print(f'  {len(c5):,} 5-min candles, {time.time()-t0:.1f}s', flush=True)

# ─── Sessions ──────────────────────────────────────────────────────────
sessions = {}
for sd, grp in c5.groupby('session_date'):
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

T07,T09,T0930,T10,T12 = 420, 540, 570, 600, 720
MAX_WAIT_MIN = 180  # max time to wait for a retracement

# ─── FVG detection ─────────────────────────────────────────────────────
def find_bearish_fvg(candles):
    """Find bearish FVGs in a list of candles (5-min).
    Bearish FVG: candle i's low > candle i+2's high (gap down).
    Returns list of (candle_idx, gap_top, gap_bottom) where
    gap_top = candle i's low, gap_bottom = candle i+2's high.
    """
    fvgs = []
    for i in range(len(candles) - 2):
        c1 = candles.iloc[i]
        c3 = candles.iloc[i+2]
        if c1.low > c3.high:
            # The FVG is between c1.low (top) and c3.high (bottom)
            fvgs.append((i, c1.low, c3.high))
    return fvgs

def price_in_fvg(price, fvgs):
    """Check if price is within any FVG zone."""
    for _, top, bottom in fvgs:
        if bottom <= price <= top:
            return True, top, bottom
    return False, None, None

# ─── Backtest ──────────────────────────────────────────────────────────
trades = []

for sd, sc in sorted(sessions.items()):
    is_wf = sd in wf_dates
    if sd not in sessions:
        continue

    # ── 1. Compute break_2h_low ───────────────────────────────────────
    asia = sc[(sc['jst_min'] >= T07) & (sc['jst_min'] < T09)]
    if len(asia) == 0:
        continue
    asia_low = asia['low'].min()
    asia_high = asia['high'].max()
    asia_open = asia.iloc[0].open

    post_asia = sc[sc['jst_min_fe'] >= T09]
    break_mask = post_asia['low'] < asia_low
    if not break_mask.any():
        continue
    break_idx_in_post = break_mask.idxmax()
    break_row = sc.loc[break_idx_in_post]
    break_price = break_row['close']
    break_candle_idx = sc.index.get_loc(break_idx_in_post)

    # Candles after break (inclusive of break candle for FVG detection)
    post = sc.iloc[break_candle_idx:]

    if len(post) < 5:
        continue

    # ── 2. Find impulse & retracement ─────────────────────────────────
    # The impulse is defined as: from break to the lowest low before
    # a "retracement" of at least N consecutive 5-min candles with higher lows
    # Simplification: find the lowest low in the first 60 min post-break
    # Then see if price retraces 50% of that impulse

    impulse_window = post[post['jst_min_fe'] <= post.iloc[0]['jst_min_fe'] + 60]
    if len(impulse_window) < 3:
        continue

    impulse_low_idx = impulse_window['low'].idxmin()
    impulse_low = impulse_window['low'].min()
    impulse_low_pos = sc.index.get_loc(impulse_low_idx) - break_candle_idx  # position in post

    impulse_size = break_price - impulse_low
    if impulse_size <= 0:
        continue  # no valid impulse

    # ── 3. Look for retracement to 50% level ──────────────────────────
    retrace_target = impulse_low + 0.5 * impulse_size
    retrace_high_target = impulse_low + 0.618 * impulse_size  # 61.8% level
    retrace_low_target = impulse_low + 0.382 * impulse_size   # 38.2% level

    # Candles after the impulse low
    post_impulse = post.iloc[impulse_low_pos + 1:]
    if len(post_impulse) == 0:
        continue

    # Find if/when price retraces to the 50% level
    retrace_hit = post_impulse[post_impulse['high'] >= retrace_target]
    if len(retrace_hit) == 0:
        continue  # no retracement to 50% level — skip

    retrace_entry_idx = retrace_hit.index[0]
    retrace_entry_row = sc.loc[retrace_entry_idx]
    retrace_entry_price = retrace_entry_row['close']

    # ── 4. Compute FVGs in the impulse range ──────────────────────────
    # All candles from break to impulse low
    impulse_candles = post.iloc[:impulse_low_pos + 1]
    fvgs = find_bearish_fvg(impulse_candles)

    # Check if the retracement price is within any FVG
    in_fvg, fvg_top, fvg_bottom = price_in_fvg(retrace_entry_price, fvgs)

    # ── 5. Entry variants ──────────────────────────────────────────────
    entry_num = [
        ('retrace_50', retrace_entry_price, retrace_entry_row),
    ]

    for entry_label, entry_price, entry_row in entry_num:
        if entry_price is None:
            continue

        entry_idx = sc.index.get_loc(entry_row.name)
        entry_time = entry_row['jst']

        # ── 6. Stops ─────────────────────────────────────────────────
        # Stop A: above Asia high
        stop_asia = asia_high * 1.001
        # Stop B: above the impulse start (break candle high)
        stop_impulse = max(break_row['high'], asia_high) * 1.001
        # Stop C: above the retracement candle high (tightest)
        stop_tight = entry_row['high'] * 1.001
        # Stop D: above the impulse high (the high of the move)
        impulse_high = impulse_candles['high'].max()
        stop_impulse_high = impulse_high * 1.001

        for stop_label, stop_price in [
            ('sl_asia_high', stop_asia),
            ('sl_impulse_top', stop_impulse),
            ('sl_tight', stop_tight),
            ('sl_impulse_high', stop_impulse_high),
        ]:
            # Post-entry candles
            post_entry = sc.iloc[entry_idx + 1:]
            if len(post_entry) == 0:
                continue

            # Check stop hit
            stop_hit = np.any(post_entry['high'].values >= stop_price)

            if stop_hit:
                # Find when stop was hit
                stop_idx = np.where(post_entry['high'].values >= stop_price)[0][0]
                exit_price = stop_price
                exit_time = post_entry.iloc[stop_idx]['jst']
                exit_reason = 'stop'
            else:
                exit_price = post_entry.iloc[-1]['close']
                exit_time = post_entry.iloc[-1]['jst']
                exit_reason = 'close'

            pnl = (entry_price - exit_price) / entry_price * 100
            hold_hours = (exit_time - entry_time).total_seconds() / 3600

            trades.append(dict(
                sd=sd, is_wf=is_wf,
                entry_type=entry_label, stop_type=stop_label,
                entry_time=entry_time, entry_price=round(entry_price, 1),
                exit_time=exit_time, exit_price=round(exit_price, 1),
                exit_reason=exit_reason,
                pnl=round(pnl, 2), hold_hours=round(hold_hours, 1),
                stop_price=round(stop_price, 1),
                impulse_size=round(impulse_size, 1),
                impulse_low=round(impulse_low, 1),
                retrace_target=round(retrace_target, 1),
                in_fvg=in_fvg,
            ))

print(f'\nTotal trades: {len(trades)}')

# ─── Results ───────────────────────────────────────────────────────────
df = pd.DataFrame(trades)

print('\n' + '=' * 100)
print('BEST BY TOTAL PNL (min 5 trades)')
print('=' * 100)
grouped = df.groupby(['entry_type','stop_type']).agg(
    trades=('pnl','count'),
    wins=('pnl', lambda x: (x>0).sum()),
    wr=('pnl', lambda x: (x>0).sum()/len(x)*100),
    avg=('pnl','mean'),
    total=('pnl','sum'),
    wf_trades=('is_wf','sum'),
).reset_index()
grouped['avg'] = grouped['avg'].round(3)
grouped['total'] = grouped['total'].round(1)
grouped = grouped[grouped['trades'] >= 5]

for _, r in grouped.sort_values('total', ascending=False).head(20).iterrows():
    p = r['wf_trades'] / r['trades'] * 100
    print(f'  {r["entry_type"]:<15s} / {r["stop_type"]:<20s}  T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  tot={r["total"]:>+7.1f}%  WF={r["wf_trades"]:>3d}({p:.0f}%)')

# ─── Compare: retrace_50 with tight stop, separately for FVG vs no-FVG ─
print('\n' + '=' * 100)
print('50% RETRACEMENT ENTRY: FVG vs NO-FVG (tight stop only)')
print('=' * 100)
for fvg_val in [True, False]:
    sub = df[(df['entry_type']=='retrace_50') & (df['stop_type']=='sl_tight') & (df['in_fvg']==fvg_val)]
    if len(sub) < 3:
        continue
    wf_n = sub['is_wf'].sum()
    wr = (sub['pnl'] > 0).mean() * 100
    avg = sub['pnl'].mean()
    tot = sub['pnl'].sum()
    print(f'  FVG={fvg_val:>5}: T={len(sub):>4d}  WF={wf_n:>3d}({wf_n/len(sub)*100:.0f}%)  '
          f'WR={wr:>5.1f}%  avg={avg:>+6.3f}%  tot={tot:>+7.1f}%')

# ─── Compare all stop types for retrace_50 ─────────────────────────────
print('\n' + '=' * 100)
print('50% RETRACEMENT: ALL STOP TYPES')
print('=' * 100)
for stop_label in ['sl_tight', 'sl_asia_high', 'sl_impulse_top', 'sl_impulse_high']:
    sub = df[(df['entry_type']=='retrace_50') & (df['stop_type']==stop_label)]
    if len(sub) < 3:
        continue
    wf_n = sub['is_wf'].sum()
    wr = (sub['pnl'] > 0).mean() * 100
    avg = sub['pnl'].mean()
    tot = sub['pnl'].sum()
    stop_hit = (sub['exit_reason']=='stop').mean() * 100
    print(f'  {stop_label:<20s}: T={len(sub):>4d}  WF={wf_n:>3d}({wf_n/len(sub)*100:.0f}%)  '
          f'WR={wr:>5.1f}%  avg={avg:>+6.3f}%  tot={tot:>+7.1f}%  stop%={stop_hit:.0f}%')

# ─── Time distribution of retracement entries ─────────────────────────
print('\n' + '=' * 100)
print('WHEN DO RETRACEMENTS HIT? (entry JST hour)')
print('=' * 100)
ret = df[df['entry_type']=='retrace_50'].copy()
ret['entry_hour'] = pd.to_datetime(ret['entry_time']).dt.hour + pd.to_datetime(ret['entry_time']).dt.minute / 60
for h in range(9, 16):
    sub = ret[(ret['entry_hour'] >= h) & (ret['entry_hour'] < h+1)]
    if len(sub) == 0:
        continue
    wf_n = sub['is_wf'].sum()
    print(f'  {h:02d}:00-{h+1:02d}:00 JST: T={len(sub):>4d}  WF={wf_n:>3d}({wf_n/len(sub)*100:.0f}%)  '
          f'avg={sub["pnl"].mean():>+6.3f}%')

# ─── Save ──────────────────────────────────────────────────────────────
df.to_csv(OUT / 'jp225_retracement_entry.csv', index=False)
print(f'\nSaved. {time.time()-t0:.1f}s', flush=True)
