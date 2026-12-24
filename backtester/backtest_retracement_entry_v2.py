"""
V2: Proper pullback entry.

Better approach:
1. Break_2h_low occurs (trigger)
2. Track the first substantial impulse: from break to the low where
   price retraces >= 30% of the total move (this defines impulse end)
3. After impulse end, look for the 50% retracement zone (38.2%-61.8%)
4. Entry signal: price enters the 50% zone AND shows rejection
   (next 5-min candle closes bearish after touching the zone)
5. Stop: above the retracement high
6. Exit: at session close OR at a trailing stop

Key difference from v1: we find the TRUE impulse end (first significant bounce),
not just the lowest point in a fixed window.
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
print(f'  {len(data):,} rows, {time.time()-t0:.1f}s', flush=True)

# ─── 5-min candles ────────────────────────────────────────────────────
data['5min_key'] = data['jst'].dt.floor('5min')
c5 = data.groupby(['session_date','5min_key']).agg(
    time=('time','first'), jst=('jst','first'),
    open=('open','first'), high=('high','max'),
    low=('low','min'), close=('close','last'), volume=('volume','sum'),
).reset_index()
c5['jst_min'] = c5['jst'].dt.hour * 60 + c5['jst'].dt.minute
c5 = c5.sort_values('jst').reset_index(drop=True)
c5['jst_min_fe'] = c5['jst_min'].values.astype(float)
# Fix rollover within sessions
for sd, grp in c5.groupby('session_date'):
    roll = grp['jst_min'].diff() < -500
    if roll.any():
        adj = roll.cumsum() * 1440
        c5.loc[grp.index, 'jst_min_fe'] = grp['jst_min'] + adj

# ─── WF dates ──────────────────────────────────────────────────────────
wf = pd.read_excel(OUT / 'jp225_waterfall_analysis.xlsx', sheet_name='Waterfall Days')
wf_dates = set(pd.to_datetime(d).date() for d in wf['Date'])

T07,T09 = 420, 540

# ─── FVG detection ─────────────────────────────────────────────────────
def find_bearish_fvgs(candles):
    """Return list of (gap_top, gap_bottom) for bearish FVGs."""
    fvgs = []
    for i in range(len(candles) - 2):
        c1 = candles.iloc[i]
        c3 = candles.iloc[i+2]
        if c1.low > c3.high:
            fvgs.append((c1.low, c3.high))
    return fvgs

def price_in_fvg_zone(price, fvgs, tolerance=0.0):
    """Check if price is within a FVG (with optional tolerance outside)."""
    for top, bottom in fvgs:
        if (price >= bottom * (1 - tolerance)) and (price <= top * (1 + tolerance)):
            return True, top, bottom
    return False, None, None

# ─── Main loop ─────────────────────────────────────────────────────────
trades = []

for sd, sc in c5.groupby('session_date'):
    sc = sc.sort_values('jst_min_fe').reset_index(drop=True)
    is_wf = sd in wf_dates

    # ── Break_2h_low ─────────────────────────────────────────────────
    asia = sc[(sc['jst_min'] >= T07) & (sc['jst_min'] < T09)]
    if len(asia) == 0:
        continue
    asia_low = asia['low'].min()
    asia_high = asia['high'].max()

    post_asia = sc[sc['jst_min_fe'] >= T09]
    break_hit = post_asia[post_asia['low'] < asia_low]
    if len(break_hit) == 0:
        continue
    break_idx = break_hit.index[0]
    break_row = sc.loc[break_idx]
    break_price = break_row['close']

    # ── Find the TRUE impulse ─────────────────────────────────────────
    # After the break, track the running lowest low.
    # The impulse ends when price retraces >= 30% from the current low.
    post = sc.iloc[break_idx + 1:].copy()
    if len(post) < 5:
        continue

    cum_low = post['low'].values
    cum_low_arr = np.minimum.accumulate(cum_low)

    impulse_low = None
    impulse_low_idx = None
    impulse_end = None
    retrace_confirmed = False

    # Find the true impulse end: first time retracement from running low > 30%
    for i in range(1, len(post)):
        current_low = cum_low_arr[i]
        current_high = post.iloc[:i+1]['high'].max()
        # Retracement % from the running low up to the running high
        if impulse_low is None or current_low < impulse_low:
            impulse_low = current_low
            impulse_low_idx = post.index[i]

        # Check if we have a >=30% retracement from the running low back up
        retrace_from_low = (current_high - impulse_low) / (break_price - impulse_low) * 100 if (break_price - impulse_low) > 0 else 0

        if retrace_from_low >= 30:
            impulse_end = i
            retrace_confirmed = True
            break

    if not retrace_confirmed or impulse_low is None:
        continue  # never retraced 30% — pure waterfall, no pullback

    # The impulse is from break_price down to impulse_low
    impulse_size = break_price - impulse_low
    if impulse_size <= 0:
        continue

    # ── Post-impulse: wait for retracement to hit 50% zone ──────────
    post_impulse = post.iloc[impulse_end + 1:]
    if len(post_impulse) < 2:
        continue

    # The 50% retracement zone (38.2%-61.8%)
    zone_bottom = impulse_low + 0.382 * impulse_size
    zone_top = impulse_low + 0.618 * impulse_size

    # FVGs in the impulse range
    impulse_candles = post.iloc[:impulse_end + 1]
    fvgs = find_bearish_fvgs(pd.concat([sc.iloc[break_idx:break_idx+1], impulse_candles]))

    # Wait for price to enter the zone
    entered_zone = False
    entry_idx = None

    for i in range(len(post_impulse)):
        row = post_impulse.iloc[i]
        if row['high'] >= zone_bottom and row['low'] <= zone_top:
            # Price has entered the retracement zone
            # Now check for bearish confirmation on the NEXT candle
            if i + 1 < len(post_impulse):
                next_row = post_impulse.iloc[i + 1]
                if next_row['close'] < next_row['open']:
                    # Bearish confirmation: enter at close of bearish bar
                    entry_idx = next_row.name
                    break

    if entry_idx is None:
        # Try without confirmation signal (enter at zone touch)
        for i in range(len(post_impulse)):
            row = post_impulse.iloc[i]
            if row['high'] >= zone_bottom:
                entry_idx = row.name
                break

    if entry_idx is None:
        continue

    entry_row = sc.loc[entry_idx]
    entry_price = entry_row['close']

    # ── Check if entry price is near a FVG ──────────────────────────
    in_fvg, fvg_top, fvg_bottom = price_in_fvg_zone(entry_price, fvgs, tolerance=0.01)
    fvg_dist = 0
    if in_fvg:
        fvg_dist = abs(entry_price - (fvg_top + fvg_bottom) / 2) / entry_price * 100

    # ── Stop levels ─────────────────────────────────────────────────
    # The retracement high is the highest point reached in the retracement
    retrace_high = post_impulse.iloc[:post_impulse.index.get_loc(entry_idx) + 1]['high'].max()
    sl_retrace_high = retrace_high * 1.001
    sl_asia_high = asia_high * 1.001
    sl_impulse_high = max(break_row['high'], impulse_candles['high'].max()) * 1.001

    # ── Exit ────────────────────────────────────────────────────────
    post_entry = sc.iloc[entry_idx + 1:]
    if len(post_entry) == 0:
        continue

    # Try multiple stop variants
    for stop_label, stop_price in [
        ('sl_retrace', sl_retrace_high),
        ('sl_asia', sl_asia_high),
        ('sl_impulse', sl_impulse_high),
    ]:
        stop_hit = np.any(post_entry['high'].values >= stop_price)
        if stop_hit:
            si = np.where(post_entry['high'].values >= stop_price)[0][0]
            exit_price = stop_price
            exit_time = post_entry.iloc[si]['jst']
            exit_reason = 'stop'
        else:
            exit_price = post_entry.iloc[-1]['close']
            exit_time = post_entry.iloc[-1]['jst']
            exit_reason = 'close'

        pnl = (entry_price - exit_price) / entry_price * 100
        mfe = (entry_price - post_entry['low'].min()) / entry_price * 100
        mae = (post_entry['high'].max() - entry_price) / entry_price * 100
        hold_hours = (exit_time - entry_row['jst']).total_seconds() / 3600

        trades.append(dict(
            sd=sd, is_wf=is_wf,
            entry_time=entry_row['jst'], entry_price=round(entry_price, 1),
            exit_time=exit_time, exit_price=round(exit_price, 1),
            exit_reason=exit_reason, stop_type=stop_label,
            pnl=round(pnl, 2), mfe=round(mfe, 2), mae=round(mae, 2),
            hold_hours=round(hold_hours, 1),
            impulse_size=round(impulse_size, 1),
            impulse_low=round(impulse_low, 1),
            retrace_high=round(retrace_high, 1),
            in_fvg=in_fvg, fvg_dist=round(fvg_dist, 3),
        ))

df = pd.DataFrame(trades)
print(f'\nTotal trades: {len(df)}', flush=True)

# ─── Results matrix ────────────────────────────────────────────────────
grouped = df.groupby(['stop_type']).agg(
    trades=('pnl','count'),
    wins=('pnl', lambda x: (x>0).sum()),
    wr=('pnl', lambda x: (x>0).sum()/len(x)*100),
    avg=('pnl','mean'), tot=('pnl','sum'),
    wf_trades=('is_wf','sum'),
    avg_mfe=('mfe','mean'), avg_mae=('mae','mean'),
).reset_index()
grouped['avg'] = grouped['avg'].round(3)
grouped['tot'] = grouped['tot'].round(1)
grouped['avg_mfe'] = grouped['avg_mfe'].round(2)
grouped['avg_mae'] = grouped['avg_mae'].round(2)

print('\n' + '=' * 90)
print('RETRACEMENT ENTRY V2: RESULTS BY STOP TYPE')
print('=' * 90)
for _, r in grouped.iterrows():
    p = r['wf_trades'] / r['trades'] * 100
    print(f'  {r["stop_type"]:<15s}  T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  '
          f'avg={r["avg"]:>+6.3f}%  tot={r["tot"]:>+7.1f}%  '
          f'WF={r["wf_trades"]:>3d}({p:.0f}%)  '
          f'MFE={r["avg_mfe"]:>+5.2f}%  MAE={r["avg_mae"]:>+5.2f}%')

# ─── WF vs non-WF breakdown ───────────────────────────────────────────
print('\n' + '=' * 90)
print('WF vs NON-WF (all stop types)')
print('=' * 90)
for wf_val in [True, False]:
    sub = df[df['is_wf'] == wf_val]
    for stop in df['stop_type'].unique():
        s = sub[sub['stop_type'] == stop]
        if len(s) < 3: continue
        wr = (s['pnl'] > 0).mean() * 100
        avg = s['pnl'].mean()
        print(f'  {"WF   " if wf_val else "nonWF"} / {stop:<12s}: T={len(s):>4d}  WR={wr:>5.1f}%  avg={avg:>+6.3f}%')

# ─── By entry hour ─────────────────────────────────────────────────────
print('\n' + '=' * 90)
print('ENTRY TIME DISTRIBUTION')
print('=' * 90)
df['entry_hour'] = pd.to_datetime(df['entry_time']).dt.hour
for h in sorted(df['entry_hour'].unique()):
    sub = df[(df['entry_hour'] == h) & (df['stop_type'] == 'sl_retrace')]
    if len(sub) < 3: continue
    wf_n = sub['is_wf'].sum()
    wr = (sub['pnl'] > 0).mean() * 100
    avg = sub['pnl'].mean()
    print(f'  {h:02d}:00 JST: T={len(sub):>4d}  WF={wf_n:>3d}({wf_n/len(sub)*100:.0f}%)  '
          f'WR={wr:>5.1f}%  avg={avg:>+6.3f}%')

# ─── Comparison with original strategy ─────────────────────────────────
print('\n' + '=' * 90)
print('COMPARISON: RETRACEMENT ENTRY vs ORIGINAL break_2h_low')
print('=' * 90)
print(f'Original: 1350 trades, ~45% WR (no filter), 466 trades @ 58.8% WR (ema5_5of5)')
print(f'Retrace:  {len(df[df["stop_type"]=="sl_retrace"])} trades '
      f'(WF days captured: {df[df["stop_type"]=="sl_retrace"]["is_wf"].sum()}/{274})')

# ─── FVG impact ────────────────────────────────────────────────────────
print('\n' + '=' * 90)
print('FVG ANALYSIS: entry near FVG vs not')
print('=' * 90)
for fvg_val in [True, False]:
    sub = df[(df['in_fvg'] == fvg_val) & (df['stop_type'] == 'sl_retrace')]
    if len(sub) < 3: continue
    wf_n = sub['is_wf'].sum()
    wr = (sub['pnl'] > 0).mean() * 100
    avg = sub['pnl'].mean()
    tot = sub['pnl'].sum()
    print(f'  FVG={fvg_val:>5}: T={len(sub):>4d}  WF={wf_n:>3d}({wf_n/len(sub)*100:.0f}%)  '
          f'WR={wr:>5.1f}%  avg={avg:>+6.3f}%  tot={tot:>+7.1f}%')

# ─── Save ──────────────────────────────────────────────────────────────
df.to_csv(OUT / 'jp225_retracement_entry_v2.csv', index=False)
print(f'\nSaved. {time.time()-t0:.1f}s', flush=True)
