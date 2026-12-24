"""
V3: Retracement + FVG + EMA filter.

Focus on what works:
1. FVG retracement entries (202 trades, +13.8% total)
2. Combine with EMA filter (ema5_5of5)
3. Test different retracement levels (not just 50%)
4. Test trailing exit instead of fixed hold
5. Time-of-day filters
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
for sd, grp in c5.groupby('session_date'):
    roll = grp['jst_min'].diff() < -500
    if roll.any():
        adj = roll.cumsum() * 1440
        c5.loc[grp.index, 'jst_min_fe'] = grp['jst_min'] + adj

# ─── 15-min candles (for EMA filter) ───────────────────────────────────
data['15min_key'] = data['jst'].dt.floor('15min')
c15 = data.groupby(['session_date','15min_key']).agg(
    jst=('jst','first'), open=('open','first'),
    high=('high','max'), low=('low','min'),
    close=('close','last'), volume=('volume','sum'),
).reset_index()
c15['jst_min'] = c15['jst'].dt.hour * 60 + c15['jst'].dt.minute
c15 = c15.sort_values('jst').reset_index(drop=True)
c15['jst_min_fe'] = c15['jst_min'].values.astype(float)
for sd, grp in c15.groupby('session_date'):
    roll = grp['jst_min'].diff() < -500
    if roll.any():
        adj = roll.cumsum() * 1440
        c15.loc[grp.index, 'jst_min_fe'] = grp['jst_min'] + adj

# ─── WF dates ──────────────────────────────────────────────────────────
wf = pd.read_excel(OUT / 'jp225_waterfall_analysis.xlsx', sheet_name='Waterfall Days')
wf_dates = set(pd.to_datetime(d).date() for d in wf['Date'])

T07,T09 = 420, 540

def find_bearish_fvgs(candles):
    fvgs = []
    for i in range(len(candles) - 2):
        c1 = candles.iloc[i]
        c3 = candles.iloc[i+2]
        if c1.low > c3.high:
            fvgs.append((c1.low, c3.high))
    return fvgs

def price_in_fvg(price, fvgs, tol=0.005):
    for top, bottom in fvgs:
        if price >= bottom * (1 - tol) and price <= top * (1 + tol):
            return True, top, bottom
    return False, None, None

# ─── Compute EMA filter for each session ──────────────────────────────
# ema5_5of5: first 5 post-09:00 15m candles all below EMA10
def get_ema_filter(sd):
    sc15 = c15[c15['session_date'] == sd].sort_values('jst_min_fe').reset_index(drop=True)
    if len(sc15) < 10:
        return False
    sc15['ema10'] = sc15['close'].ewm(span=10, adjust=False).mean()
    post9 = sc15[sc15['jst_min_fe'] >= T09].head(5)
    if len(post9) < 5:
        return False
    return all(row.close < row.ema10 for _, row in post9.iterrows())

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

    # ── Find impulse ─────────────────────────────────────────────────
    post = sc.iloc[break_idx + 1:].copy()
    if len(post) < 5:
        continue

    # Find: first time retracement from running low exceeds X%
    for retrace_thresh in [30, 38, 50]:
        impulse_low = None
        impulse_end = None
        for i in range(1, len(post)):
            arr_low = post['low'].values[:i+1]
            c_low = arr_low.min()
            c_high = post.iloc[:i+1]['high'].max()
            if impulse_low is None or c_low < impulse_low:
                impulse_low = c_low

            retrace_pct = (c_high - impulse_low) / (break_price - impulse_low) * 100 if (break_price - impulse_low) > 0 else 0

            if retrace_pct >= retrace_thresh:
                impulse_end = i
                break

        if impulse_end is None or impulse_low is None:
            continue

        impulse_size = break_price - impulse_low
        if impulse_size <= 0:
            continue

        # ── Retracement zones ────────────────────────────────────────
        for zone_label, zone_pct in [('38.2%', 0.382), ('50%', 0.5), ('61.8%', 0.618)]:
            zone_price = impulse_low + zone_pct * impulse_size

            # ── FVGs in impulse ────────────────────────────────────────
            impulse_candles = post.iloc[:impulse_end + 1]
            fvgs = find_bearish_fvgs(pd.concat([sc.iloc[break_idx:break_idx+1], impulse_candles]))

            # Look for entry after impulse end
            post_impulse = post.iloc[impulse_end + 1:]
            if len(post_impulse) < 2:
                continue

            entry_found = False
            entry_idx = None

            for i in range(len(post_impulse)):
                row = post_impulse.iloc[i]
                if row['high'] >= zone_price and row['low'] <= zone_price * 1.003:
                    # entered zone — check if near FVG
                    in_fvg, fvg_top, fvg_bottom = price_in_fvg(row['close'], fvgs, tol=0.01)
                    # Also check the NEXT candle for bearish confirmation
                    if i + 1 < len(post_impulse):
                        nr = post_impulse.iloc[i + 1]
                        if nr['close'] < nr['open']:
                            entry_idx = nr.name
                            entry_found = True
                            break

                    if not entry_found:
                        # No confirmation needed if near FVG
                        if in_fvg:
                            entry_idx = row.name
                            entry_found = True
                            break

            if not entry_found:
                continue

            entry_row = sc.loc[entry_idx]
            entry_price = entry_row['close']

            # ── FVG check ────────────────────────────────────────────
            in_fvg, fvg_top, fvg_bottom = price_in_fvg(entry_price, fvgs, tol=0.01)

            # ── EMA filter ────────────────────────────────────────────
            ema_ok = get_ema_filter(sd)

            # ── Stops ────────────────────────────────────────────────
            retrace_high = post_impulse.iloc[:post_impulse.index.get_loc(entry_idx) + 1]['high'].max()
            sl_retrace = retrace_high * 1.001
            sl_asia = asia_high * 1.001
            sl_impulse = max(break_row['high'], impulse_candles['high'].max()) * 1.001

            # ── Exits ────────────────────────────────────────────────
            post_entry = sc.iloc[entry_idx + 1:]
            if len(post_entry) == 0:
                continue

            for stop_label, stop_price in [
                ('sl_retrace', sl_retrace),
                ('sl_asia', sl_asia),
                ('sl_impulse', sl_impulse),
            ]:
                # Stop hit?
                hit = np.where(post_entry['high'].values >= stop_price)[0]
                if len(hit) > 0:
                    ei = hit[0]
                    ep = stop_price
                    reason = 'stop'
                else:
                    ei = len(post_entry) - 1
                    ep = post_entry.iloc[-1].close
                    reason = 'close'

                pnl = (entry_price - ep) / entry_price * 100
                mfe = (entry_price - post_entry['low'].min()) / entry_price * 100
                mae = (post_entry['high'].max() - entry_price) / entry_price * 100

                trades.append(dict(
                    sd=sd, is_wf=is_wf, ema_ok=ema_ok, in_fvg=in_fvg,
                    entry_time=entry_row['jst'], entry_price=round(entry_price, 1),
                    stop_type=stop_label, pnl=round(pnl, 2),
                    mfe=round(mfe, 2), mae=round(mae, 2),
                    retrace_thresh=retrace_thresh, zone_pct=int(zone_pct*1000),
                    exit_reason=reason,
                ))

df = pd.DataFrame(trades)
print(f'Total trades: {len(df)}', flush=True)

# ─── ANALYSIS ──────────────────────────────────────────────────────────
print('\n' + '=' * 90)
print('TOP COMBOS: FVG + retrace_thresh + zone + stop')
print('(sorted by total PnL, min 10 trades)')
print('=' * 90)

grouped = df.groupby(['retrace_thresh','zone_pct','stop_type','in_fvg','ema_ok']).agg(
    n=('pnl','count'),
    wr=('pnl', lambda x: (x>0).mean()*100),
    avg=('pnl','mean'),
    total=('pnl','sum'),
    wf=('is_wf','sum'),
).reset_index()
grouped['avg'] = grouped['avg'].round(3)
grouped['total'] = grouped['total'].round(1)
grouped = grouped[grouped['n'] >= 10]

for _, r in grouped.sort_values('total', ascending=False).head(30).iterrows():
    print(f'  retr={r["retrace_thresh"]}% zone={r["zone_pct"]/10:.1f}% '
          f'stop={r["stop_type"]:<12s} '
          f'FVG={int(r["in_fvg"])} EMA={int(r["ema_ok"])}  '
          f'T={r["n"]:>4d}  WR={r["wr"]:>5.1f}%  '
          f'avg={r["avg"]:>+6.3f}%  tot={r["total"]:>+7.1f}%  '
          f'WF={r["wf"]:>3d}({r["wf"]/r["n"]*100:.0f}%)')

# ─── FVG only, EMA only ────────────────────────────────────────────────
print('\n' + '=' * 90)
print('FVG FILTER ONLY (best combos)')
print('=' * 90)
for fvg in [True, False]:
    sub = df[(df['in_fvg'] == fvg) & (df['stop_type'] == 'sl_impulse') & (df['retrace_thresh'] == 30) & (df['zone_pct'] == 500)]
    if len(sub) < 5: continue
    wf_n = sub['is_wf'].sum()
    wr = (sub['pnl'] > 0).mean() * 100
    avg = sub['pnl'].mean()
    tot = sub['pnl'].sum()
    print(f'  FVG={fvg}: T={len(sub):>4d}  WF={wf_n:>3d}({wf_n/len(sub)*100:.0f}%)  '
          f'WR={wr:>5.1f}%  avg={avg:>+6.3f}%  tot={tot:>+7.1f}%')

print('\n' + '=' * 90)
print('EMA FILTER ONLY (best combos)')
print('=' * 90)
for ema in [True, False]:
    sub = df[(df['ema_ok'] == ema) & (df['stop_type'] == 'sl_impulse') & (df['retrace_thresh'] == 30) & (df['zone_pct'] == 500)]
    if len(sub) < 5: continue
    wf_n = sub['is_wf'].sum()
    wr = (sub['pnl'] > 0).mean() * 100
    avg = sub['pnl'].mean()
    tot = sub['pnl'].sum()
    print(f'  EMA={ema}: T={len(sub):>4d}  WF={wf_n:>3d}({wf_n/len(sub)*100:.0f}%)  '
          f'WR={wr:>5.1f}%  avg={avg:>+6.3f}%  tot={tot:>+7.1f}%')

# ─── BEST SINGLE COMBO ─────────────────────────────────────────────────
print('\n' + '=' * 90)
print('BEST COMBO BREAKDOWN (retrace 30%, zone 50%, sl_impulse, FVG, EMA)')
print('=' * 90)
best = df[(df['retrace_thresh'] == 30) & (df['zone_pct'] == 500) & 
          (df['stop_type'] == 'sl_impulse') & (df['in_fvg'] == True) & (df['ema_ok'] == True)]
if len(best) >= 5:
    wf_n = best['is_wf'].sum()
    wf_sub = best[best['is_wf']]
    nwf_sub = best[~best['is_wf']]
    print(f'  Total:    T={len(best):>4d}  WR={(best["pnl"]>0).mean()*100:.1f}%  '
          f'avg={best["pnl"].mean():+.3f}%  tot={best["pnl"].sum():+.1f}%')
    print(f'  WF days:  T={len(wf_sub):>4d}  WR={(wf_sub["pnl"]>0).mean()*100:.1f}%  '
          f'avg={wf_sub["pnl"].mean():+.3f}%')
    print(f'  non-WF:   T={len(nwf_sub):>4d}  WR={(nwf_sub["pnl"]>0).mean()*100:.1f}%  '
          f'avg={nwf_sub["pnl"].mean():+.3f}%')
else:
    print('  Too few trades')

# ─── Save ──────────────────────────────────────────────────────────────
df.to_csv(OUT / 'jp225_retracement_entry_v3.csv', index=False)
print(f'\nSaved. {time.time()-t0:.1f}s', flush=True)
