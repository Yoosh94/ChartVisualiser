"""
Comprehensive optimization: short + long strategies.
All sessions (not just WF), all combos, year-by-year.
Then bullish flip for "space rocket" days.
"""

import pandas as pd, numpy as np, time, sys
from pathlib import Path
from datetime import timedelta, datetime
from itertools import product

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
sys.stdout.reconfigure(line_buffering=True)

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

# ─── Build 15-min candles (for EMA filter) ────────────────────────────
data['15m_key'] = data['jst'].dt.floor('15min')
c15 = data.groupby(['session_date','15m_key']).agg(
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
c15['ema10'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=10, adjust=False).mean())
c15['below_ema'] = c15['close'] < c15['ema10']
c15['above_ema'] = c15['close'] > c15['ema10']
print(f'  {len(c15):,} 15m candles', flush=True)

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
print(f'  {len(sessions)} sessions', flush=True)

# ─── WF / Space Rocket definitions ────────────────────────────────────
# WF: session close < open by >1%
# Space Rocket: session close > open by >1%
wf_dates = set()
sr_dates = set()
for sd, sc in sessions.items():
    sess_open = sc.iloc[0].open
    sess_close = sc.iloc[-1].close
    ret = (sess_close - sess_open) / sess_open * 100
    if ret < -1.0:
        wf_dates.add(sd)
    if ret > 1.0:
        sr_dates.add(sd)
print(f'WF days: {len(wf_dates)}, SR days: {len(sr_dates)}')

# ─── Entry/Filter/Exit/Stop definitions ──────────────────────────────
T07, T09, T10, T12, T15 = 420, 540, 600, 720, 900
entry_map = {}
exit_map = {}
stop_map = {}

# Entries
def calc_entries(sc):
    """Compute entry prices/times for all entry rules"""
    r = {}
    # break_2h_low: break below 07-09 low
    e2 = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(e2)>0:
        s=e2['low'].min()
        tr=sc[(sc['jst_min']>=T09)&(sc['low']<s)]
        if len(tr)>0: r['break_2h_low']=(tr.index[0], tr.iloc[0].close)
    # break_3h_low: break below 07-10 low
    e3 = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T10)]
    if len(e3)>0:
        s=e3['low'].min()
        tr=sc[(sc['jst_min']>=T10)&(sc['low']<s)]
        if len(tr)>0: r['break_3h_low']=(tr.index[0], tr.iloc[0].close)
    # break_5h_low
    e5 = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T12)]
    if len(e5)>0:
        s=e5['low'].min()
        tr=sc[(sc['jst_min']>=T12)&(sc['low']<s)]
        if len(tr)>0: r['break_5h_low']=(tr.index[0], tr.iloc[0].close)
    # entry_at_12
    e12 = sc[sc['jst_min']>=T12]
    if len(e12)>0: r['entry_at_12']=(e12.index[0], e12.iloc[0].close)
    # entry_at_15
    e15 = sc[sc['jst_min']>=T15]
    if len(e15)>0: r['entry_at_15']=(e15.index[0], e15.iloc[0].close)
    # BULLISH: break above 07-09 high
    e2h = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(e2h)>0:
        h=e2h['high'].max()
        tr=sc[(sc['jst_min']>=T09)&(sc['high']>h)]
        if len(tr)>0: r['break_2h_high']=(tr.index[0], tr.iloc[0].close)
    # BULLISH: break above 07-10 high
    e3h = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T10)]
    if len(e3h)>0:
        h=e3h['high'].max()
        tr=sc[(sc['jst_min']>=T10)&(sc['high']>h)]
        if len(tr)>0: r['break_3h_high']=(tr.index[0], tr.iloc[0].close)
    return r

# EMA filters
def get_ema_filter(sd, direction='short'):
    """EMA filter: first 5 post-09:00 15m candles all below/above EMA10"""
    sc15 = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    post9 = sc15[sc15['jst_min_fe'] >= T09].head(5)
    if len(post9) < 5:
        return False
    if direction == 'short':
        return post9['below_ema'].all()
    else:
        return post9['above_ema'].all()

# Also compute 09:00-09:30 candle stats
def get_0930_stats(sc):
    c30 = sc[(sc['jst_min']>=540)&(sc['jst_min']<570)]
    if len(c30)==0: return None
    return {
        'bearish': c30.iloc[-1].close < c30.iloc[0].open,
        'range_pct': (c30['high'].max()-c30['low'].min())/c30.iloc[0].open*100
    }

# ─── SHORT TRADES ──────────────────────────────────────────────────────
print('\n=== SHORT OPTIMIZATION ===', flush=True)

short_trades = []
short_count = 0

for sd, sc in sessions.items():
    entries = calc_entries(sc)
    if len(entries) == 0:
        continue

    c30_stats = get_0930_stats(sc)
    ema_short = get_ema_filter(sd, 'short')
    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    asia_high = asia['high'].max() if len(asia)>0 else None
    asia_low = asia['low'].min() if len(asia)>0 else None
    sess_open = sc.iloc[0].open
    sess_close = sc.iloc[-1].close
    is_wf = sd in wf_dates

    for er_name, (eidx, ep) in entries.items():
        # Only short entry rules
        if 'high' in er_name or 'low' not in er_name:
            continue

        post = sc.iloc[eidx+1:]
        if len(post) == 0:
            continue

        highs = post['high'].values
        lows = post['low'].values
        closes = post['close'].values
        jst_arr = post['jst_min_fe'].values
        n = len(post)
        cum_low = np.minimum.accumulate(lows)
        cum_high = np.maximum.accumulate(highs)

        # Filters
        filters = {
            'no_filter': True,
            'ema5_5of5': ema_short,
            'c30_bearish': c30_stats and c30_stats['bearish'],
            'ema_c30': ema_short and (c30_stats and c30_stats['bearish']),
        }

        exit_rules = ['time_21','time_00','time_03','time_06','trail_03','trail_05','trail_10']
        exit_min_map = {'time_21':21*60,'time_00':24*60,'time_03':27*60,'time_06':30*60}
        trail_map = {'trail_03':0.3,'trail_05':0.5,'trail_10':1.0}
        stop_map_def = {'sl_03pct':1.003,'sl_05pct':1.005,'sl_1pct':1.01,'sl_2pct':1.02,'sl_3pct':1.03}
        stop_rules = ['sl_03pct','sl_05pct','sl_1pct','sl_2pct','sl_3pct','sl_high']

        for xr, sr in product(exit_rules, stop_rules):
            exit_reason = None
            exit_idx = None

            # Stop
            if sr == 'sl_high':
                stop_price = sc.loc[:eidx,'high'].max() * 1.001
            elif sr in stop_map_def:
                stop_price = ep * stop_map_def[sr]
            else:
                continue

            if stop_price is not None:
                hit = np.where(highs >= stop_price)[0]
                if len(hit) > 0:
                    exit_idx = hit[0]
                    exit_reason = 'stop'

            # Time exit
            if xr in exit_min_map:
                target = exit_min_map[xr]
                hit = np.where(jst_arr >= target)[0]
                if len(hit) > 0:
                    ci = hit[0]
                    if exit_idx is None or ci < exit_idx:
                        exit_idx = ci
                        exit_reason = 'exit_time'

            # Trail exit
            if xr in trail_map:
                tp = trail_map[xr]
                bounce = (highs - cum_low) / cum_low * 100
                hit = np.where(bounce >= tp)[0]
                if len(hit) > 0:
                    ci = hit[0]
                    if exit_idx is None or ci < exit_idx:
                        exit_idx = ci
                        exit_reason = 'trail'

            if exit_idx is None:
                exit_idx = n - 1
                exit_reason = 'close'

            xp = stop_price if exit_reason == 'stop' else closes[exit_idx]
            pnl = (ep - xp) / ep * 100

            for f_name, f_active in filters.items():
                if not f_active:
                    continue
                short_trades.append(dict(
                    sd=sd, is_wf=is_wf, entry=er_name, exit=xr, stop=sr,
                    filter=f_name, pnl=round(pnl,2), reason=exit_reason,
                ))

    short_count += 1
    if short_count % 200 == 0:
        print(f'  processed {short_count} sessions...', flush=True)

print(f'Total short trades: {len(short_trades)}', flush=True)
df_short = pd.DataFrame(short_trades)

# ─── SHORT RESULTS ─────────────────────────────────────────────────────
print('\n=== SHORT RESULTS ===', flush=True)

def summarize(df, group_cols, min_trades=10):
    label_col = next((c for c in ['is_wf','is_sr'] if c in df.columns), None)
    agg_dict = dict(
        trades=('pnl','count'),
        wins=('pnl', lambda x: (x>0).sum()),
        wr=('pnl', lambda x: (x>0).sum()/len(x)*100),
        avg=('pnl','mean'),
        total=('pnl','sum'),
    )
    if label_col:
        agg_dict['label_hits'] = (label_col,'sum')
    grouped = df.groupby(group_cols).agg(**agg_dict).reset_index()
    grouped['avg'] = grouped['avg'].round(3)
    grouped['total'] = grouped['total'].round(1)
    if 'label_hits' not in grouped.columns:
        grouped['label_hits'] = 0
    return grouped[grouped['trades'] >= min_trades]

short_agg = summarize(df_short, ['entry','exit','stop','filter'])
print(f'\nTop 20 by total PnL:')
for _, r in short_agg.sort_values('total', ascending=False).head(20).iterrows():
    print(f'  {r["entry"]:<15s} / {r["exit"]:<10s} / {r["stop"]:<10s} / {r["filter"]:<12s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  '
           f'tot={r["total"]:>+7.1f}%  WF_hits={r["label_hits"]:>3d}')

# Year-by-year for best combo
print(f'\n=== YEAR-BY-YEAR: BEST SHORT COMBO ===')
best_short_row = short_agg.sort_values('total', ascending=False).iloc[0]
best_cols = ['entry','exit','stop','filter']
best_vals = [best_short_row[c] for c in best_cols]
print(f'Best: {best_vals}')
best_short = df_short
for c, v in zip(best_cols, best_vals):
    best_short = best_short[best_short[c] == v]
best_short = best_short.copy()
best_short['year'] = pd.Series(pd.to_datetime([str(s) for s in best_short['sd']])).dt.year.values
for yr, grp in best_short.groupby('year'):
    print(f'  {yr}: T={len(grp):>3d}  WR={(grp["pnl"]>0).mean()*100:>5.1f}%  '
          f'avg={grp["pnl"].mean():>+6.3f}%  tot={grp["pnl"].sum():>+7.1f}%')

# R gain (risking 1% per trade, 1R = 1% of account)
best_total_r = best_short['pnl'].sum()
best_avg_r = best_short['pnl'].mean()
print(f'\nBest short: {len(best_short)} trades')
print(f'  Total R: {best_total_r:+.1f}R (risking 1% per trade)')
print(f'  Avg R: {best_avg_r:+.3f}R per trade')

# ─── BULLISH SPACE ROCKET ──────────────────────────────────────────────
print('\n\n=== BULLISH SPACE ROCKET OPTIMIZATION ===', flush=True)

# Recompute 15m EMA for long (above EMA)
long_trades = []
long_count = 0

for sd, sc in sessions.items():
    entries = calc_entries(sc)
    if len(entries) == 0:
        continue

    c30_stats = get_0930_stats(sc)
    ema_long = get_ema_filter(sd, 'long')  # first 5 post-09:00 15m candles ALL above EMA10
    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    asia_high = asia['high'].max() if len(asia)>0 else None
    asia_low = asia['low'].min() if len(asia)>0 else None
    is_sr = sd in sr_dates

    for er_name, (eidx, ep) in entries.items():
        # Only LONG entry rules (break above high)
        if 'high' not in er_name:
            continue

        post = sc.iloc[eidx+1:]
        if len(post) == 0:
            continue

        highs = post['high'].values
        lows = post['low'].values
        closes = post['close'].values
        jst_arr = post['jst_min_fe'].values
        n = len(post)
        cum_low = np.minimum.accumulate(lows)
        cum_high = np.maximum.accumulate(highs)

        # Long filters
        filters = {
            'no_filter': True,
            'ema5_5of5_long': ema_long,
        }

        exit_rules = ['time_21','time_00','time_03','time_06','trail_03','trail_05','trail_10']
        exit_min_map = {'time_21':21*60,'time_00':24*60,'time_03':27*60,'time_06':30*60}
        trail_map = {'trail_03':0.3,'trail_05':0.5,'trail_10':1.0}
        stop_map_def = {'sl_03pct':0.997,'sl_05pct':0.995,'sl_1pct':0.99,'sl_2pct':0.98,'sl_3pct':0.97}
        stop_rules = ['sl_03pct','sl_05pct','sl_1pct','sl_2pct','sl_3pct','sl_low']

        for xr, sr in product(exit_rules, stop_rules):
            exit_reason = None
            exit_idx = None

            # Stop (long = below)
            if sr == 'sl_low':
                stop_price = sc.loc[:eidx,'low'].min() * 0.999
            elif sr in stop_map_def:
                stop_price = ep * stop_map_def[sr]
            else:
                continue

            if stop_price is not None:
                hit = np.where(lows <= stop_price)[0]
                if len(hit) > 0:
                    exit_idx = hit[0]
                    exit_reason = 'stop'

            # Time exit
            if xr in exit_min_map:
                target = exit_min_map[xr]
                hit = np.where(jst_arr >= target)[0]
                if len(hit) > 0:
                    ci = hit[0]
                    if exit_idx is None or ci < exit_idx:
                        exit_idx = ci
                        exit_reason = 'exit_time'

            # Trail exit for long
            if xr in trail_map:
                tp = trail_map[xr]
                pullback = (cum_high - lows) / cum_high * 100
                hit = np.where(pullback >= tp)[0]
                if len(hit) > 0:
                    ci = hit[0]
                    if exit_idx is None or ci < exit_idx:
                        exit_idx = ci
                        exit_reason = 'trail'

            if exit_idx is None:
                exit_idx = n - 1
                exit_reason = 'close'

            xp = stop_price if exit_reason == 'stop' else closes[exit_idx]
            pnl = (xp - ep) / ep * 100  # positive = profit for long

            for f_name, f_active in filters.items():
                if not f_active:
                    continue
                long_trades.append(dict(
                    sd=sd, is_sr=is_sr, entry=er_name, exit=xr, stop=sr,
                    filter=f_name, pnl=round(pnl,2), reason=exit_reason,
                ))

    long_count += 1
    if long_count % 200 == 0:
        print(f'  processed {long_count} sessions...', flush=True)

print(f'Total long trades: {len(long_trades)}', flush=True)
df_long = pd.DataFrame(long_trades)

# ─── LONG RESULTS ──────────────────────────────────────────────────────
long_agg = summarize(df_long, ['entry','exit','stop','filter'], min_trades=5)
print(f'\nTop 20 LONG by total PnL:')
for _, r in long_agg.sort_values('total', ascending=False).head(20).iterrows():
    print(f'  {r["entry"]:<15s} / {r["exit"]:<10s} / {r["stop"]:<10s} / {r["filter"]:<15s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  '
           f'tot={r["total"]:>+7.1f}%  SR={r["label_hits"]:>3d}')

# Year-by-year for best long
print(f'\n=== YEAR-BY-YEAR: BEST LONG COMBO ===')
if len(long_agg) > 0:
    best_long_row = long_agg.sort_values('total', ascending=False).iloc[0]
    best_lcols = ['entry','exit','stop','filter']
    best_lvals = [best_long_row[c] for c in best_lcols]
    print(f'Best: {best_lvals}')
    best_long = df_long
    for c, v in zip(best_lcols, best_lvals):
        best_long = best_long[best_long[c] == v]
    best_long = best_long.copy()
    best_long['year'] = pd.Series(pd.to_datetime([str(s) for s in best_long['sd']])).dt.year.values
    for yr, grp in best_long.groupby('year'):
        print(f'  {yr}: T={len(grp):>3d}  WR={(grp["pnl"]>0).mean()*100:>5.1f}%  '
              f'avg={grp["pnl"].mean():>+6.3f}%  tot={grp["pnl"].sum():>+7.1f}%')
    best_total_r_long = best_long['pnl'].sum()
    print(f'\nBest long total R: {best_total_r_long:+.1f}R')
else:
    print('No long combos with >=5 trades')

# ─── ASIA PREDICTING US SESSION ────────────────────────────────────────
print('\n\n=== ASIA SESSION PREDICTING US SESSION ===', flush=True)
print('(Asia: 07:00-15:00 JST, US: 21:30-06:00 JST)')

# Use calendar-day approach: for each date, compute Asia return and US return
asia_us_data = []
for sd, sc in sessions.items():
    # Asia session (07:00-15:00 JST)
    asia = sc[(sc['jst_min']>=420)&(sc['jst_min']<900)]
    if len(asia) < 30: continue  # need enough data
    asia_open = asia.iloc[0].open
    asia_close = asia.iloc[-1].close
    asia_high = asia['high'].max()
    asia_low = asia['low'].min()
    asia_ret = (asia_close - asia_open) / asia_open * 100
    asia_bearish = asia_ret < 0

    # US session: 21:30-06:00 JST (= overlaps into next calendar day for 00:00-06:00)
    # Actually let's use: 21:00-06:00 JST (NY opens at 21:30, but close enough)
    us1 = sc[sc['jst_min'] >= 1260]  # 21:00 onwards on current session date
    us2 = data[data['session_date'] == sd + timedelta(days=1)]
    us2 = us2[us2['jst_hour'] < 7]  # before 07:00 JST next day
    us_window = pd.concat([us1, us2]) if len(us2) > 0 else us1
    if len(us_window) < 30: continue
    us_open = us_window.iloc[0].open
    us_close = us_window.iloc[-1].close
    us_high = us_window['high'].max()
    us_low = us_window['low'].min()
    us_ret = (us_close - us_open) / us_open * 100
    us_big_move = abs(us_ret) > 1.0  # US session moved >1%
    us_big_up = us_ret > 1.0
    us_big_down = us_ret < -1.0

    is_sr = sd in sr_dates
    is_wf = sd in wf_dates

    asia_us_data.append(dict(
        sd=sd, asia_ret=asia_ret, asia_bearish=asia_bearish,
        asia_high=asia_high, asia_low=asia_low, asia_range=(asia_high-asia_low)/asia_open*100,
        us_ret=us_ret, us_big_move=us_big_move, us_big_up=us_big_up, us_big_down=us_big_down,
    ))

asia_us = pd.DataFrame(asia_us_data)
print(f'{len(asia_us)} sessions with both Asia and US data')

# Correlation
corr = asia_us['asia_ret'].corr(asia_us['us_ret'])
print(f'Asia-US return correlation: {corr:.3f}')

# Asia predicts US big moves?
print('\nAsia bearish -> US:')
sub = asia_us[asia_us['asia_bearish']]
us_down = sub['us_big_down'].mean() * 100
us_up = sub['us_big_up'].mean() * 100
us_any_big = sub['us_big_move'].mean() * 100
print(f'  US big down: {us_down:.1f}%  US big up: {us_up:.1f}%  US any big: {us_any_big:.1f}%  (n={len(sub)})')

print('\nAsia bullish -> US:')
sub = asia_us[~asia_us['asia_bearish']]
us_down = sub['us_big_down'].mean() * 100
us_up = sub['us_big_up'].mean() * 100
us_any_big = sub['us_big_move'].mean() * 100
print(f'  US big down: {us_down:.1f}%  US big up: {us_up:.1f}%  US any big: {us_any_big:.1f}%  (n={len(sub)})')

# Asia range vs US big move
print('\nAsia range percentiles -> US big move rate:')
for pct in [50, 60, 70, 80, 90]:
    thresh = asia_us['asia_range'].quantile(pct/100)
    sub = asia_us[asia_us['asia_range'] >= thresh]
    big_pct = sub['us_big_move'].mean() * 100
    print(f'  Asia range >= {pct}th ({thresh:.2f}%): {len(sub)} ses  US big move: {big_pct:.1f}%')

print(f'\nDone. {time.time()-t0:.1f}s', flush=True)
