"""
Comprehensive bullish optimization — full search space, not just flipped shorts.
Tests 12 entry rules × 11 exits × 7 stops × 10 filters = 9,240 combos.
"""
import pandas as pd, numpy as np, time, sys
from pathlib import Path
from datetime import timedelta
from itertools import product
import warnings; warnings.filterwarnings('ignore')
sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
t0 = time.time()

print('Loading data...', flush=True)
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
data['session_date'] = data['jst_date'].astype(object)
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)

# ─── 15m candles ────────────────────────────────────────────────────────
data['15m_key'] = data['jst'].dt.floor('15min')
c15 = data.groupby(['session_date','15m_key']).agg(
    jst=('jst','first'), open=('open','first'),
    high=('high','max'), low=('low','min'),
    close=('close','last'), volume=('volume','sum'),
).reset_index()
c15['jst_min'] = c15['jst'].dt.hour * 60 + c15['jst'].dt.minute
for sd, grp in c15.groupby('session_date'):
    roll_idxs = grp.index
    vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    adj = np.cumsum(roll) * 1440
    c15.loc[roll_idxs, 'jst_min_fe'] = vals + adj
# EMAs
c15['ema5'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=5, adjust=False).mean())
c15['ema10'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=10, adjust=False).mean())
c15['ema20'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=20, adjust=False).mean())
print(f'  {len(c15):,} 15m candles', flush=True)

# ─── Sessions ───────────────────────────────────────────────────────────
sessions = {}
prev_sd = None
prev_sess_open = prev_sess_close = prev_sess_high = prev_sess_low = None
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    grp['jst_min_fe'] = grp['jst_min'].values.astype(float)
    rollover = np.diff(grp['jst_min'].values, prepend=grp['jst_min'].values[0]) < -500
    if rollover.any():
        adjust = np.cumsum(rollover) * 1440
        grp['jst_min_fe'] += adjust
    sessions[sd] = grp
print(f'  {len(sessions)} sessions', flush=True)

# ─── Computed features per session ─────────────────────────────────────
T07, T09, T10, T12, T15 = 420, 540, 600, 720, 900

def get_asia(sc):
    a = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    return a if len(a) >= 3 else None

def get_first30(sc):
    f = sc[(sc['jst_min']>=540)&(sc['jst_min']<570)]
    return f if len(f) >= 3 else None

def get_post_entry_15m(sd):
    sc15 = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    return sc15

# ─── ENTRY RULES ──────────────────────────────────────────────────────
def compute_all_entries(sc, sd):
    """Returns dict of entry_name -> (entry_index, entry_price, entry_time_jst)"""
    r = {}
    asia = get_asia(sc)
    if asia is None:
        return r

    asia_high = asia['high'].max()
    asia_low = asia['low'].min()
    asia_open = asia.iloc[0].open
    asia_close = asia.iloc[-1].close

    sc15 = get_post_entry_15m(sd)
    post9 = sc15[sc15['jst_min_fe'] >= T09]

    # 1. break_2h_high: break above 07-09 high after 09:00
    t = sc[(sc['jst_min']>=T09)&(sc['high']>asia_high)]
    if len(t) > 0:
        idx = t.index[0]
        r['break_2h_high'] = (idx, t.iloc[0].close)

    # 2. break_3h_high: break above 07-10 high after 10:00
    asia3 = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T10)]
    if len(asia3) >= 3:
        h3 = asia3['high'].max()
        t = sc[(sc['jst_min']>=T10)&(sc['high']>h3)]
        if len(t) > 0:
            r['break_3h_high'] = (t.index[0], t.iloc[0].close)

    # 3. break_5h_high: break above 07-12 high after 12:00
    asia5 = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T12)]
    if len(asia5) >= 3:
        h5 = asia5['high'].max()
        t = sc[(sc['jst_min']>=T12)&(sc['high']>h5)]
        if len(t) > 0:
            r['break_5h_high'] = (t.index[0], t.iloc[0].close)

    # 4. entry_at_12: just buy at 12:00
    t = sc[sc['jst_min']>=T12]
    if len(t) > 0:
        r['entry_at_12'] = (t.index[0], t.iloc[0].close)

    # 5. gap_up_fade: first 15m at 09:00 is bullish, buy the first pullback
    if len(post9) >= 3:
        first_close = post9.iloc[0].close
        first_open = post9.iloc[0].open
        if first_close > first_open:  # first 15m bullish
            low_after = sc[(sc['jst_min']>=T09+15)&(sc.index>post9.index[0])]
            if len(low_after) > 0:
                # Buy at first dip below first 15m close
                for i in range(len(low_after)):
                    if low_after.iloc[i].low <= first_close * 0.998:
                        r['pullback_after_gap'] = (low_after.index[i], low_after.iloc[i].open)
                        break

    # 6. bullish_engulf_first30: 09:00-09:30 bullish engulfing
    c30 = get_first30(sc)
    if c30 is not None:
        c30_bear = c30.iloc[-1].close < c30.iloc[0].open
        c30_pct = (c30['high'].max() - c30['low'].min()) / c30.iloc[0].open * 100
        if not c30_bear and c30_pct >= 0.3:
            t = sc[sc['jst_min']>=570]
            if len(t) > 0:
                r['bullish_first30'] = (t.index[0], t.iloc[0].close)

    # 7. momentum_09: buy at 09:00 if gap + bullish momentum
    gap = sc.iloc[0].open - data[data['session_date']==sd-timedelta(days=1)].iloc[-1].close if sd-timedelta(days=1) in sessions else 0
    first_30 = sc[(sc['jst_min']>=540)&(sc['jst_min']<600)]
    if len(first_30) >= 5:
        roc = (first_30.iloc[-1].close - first_30.iloc[0].open) / first_30.iloc[0].open * 100
        if roc > 0.2:
            t = sc[sc['jst_min']>=600]
            if len(t) > 0:
                r['momentum_09'] = (t.index[0], t.iloc[0].close)

    # 8. break_prev_session_high: break above previous session's high
    prev = sessions.get(sd - timedelta(days=1))
    if prev is not None:
        prev_high = prev['high'].max()
        t = sc[sc['jst_min']>=T09] if sc[sc['jst_min']>=T09].iloc[0].close > prev_high else sc[(sc['jst_min']>=T09)&(sc['high']>prev_high)]
        if len(t) > 0:
            idx = t.index[0]
            r['break_prev_high'] = (idx, t.iloc[0].close)

    # 9. double_break: break Asia high AND prev session high
    prev = sessions.get(sd - timedelta(days=1))
    if prev is not None:
        prev_high = prev['high'].max()
        both_high = max(asia_high, prev_high)
        t = sc[(sc['jst_min']>=T09)&(sc['high']>both_high)]
        if len(t) > 0:
            r['double_break'] = (t.index[0], t.iloc[0].close)

    # 10. entry_at_09: buy at 09:00 regardless
    t = sc[sc['jst_min']>=540]
    if len(t) > 0:
        r['entry_at_09'] = (t.index[0], t.iloc[0].close)

    # 11. reclaim_asia: price dips below 09:00 open then reclaims above asia_high
    t = sc[sc['jst_min']>=T09]
    if len(t) > 5:
        first_5 = t.head(5)
        if first_5['low'].min() < t.iloc[0].open:  # dipped below 09:00 open
            # then reclaimed above asia_high
            reclaimed = t[(t.index > first_5.index[-1]) & (t['high'] > asia_high)]
            if len(reclaimed) > 0:
                r['reclaim_asia'] = (reclaimed.index[0], reclaimed.iloc[0].close)

    return r

# ─── FILTER DEFINITIONS ──────────────────────────────────────────────
def evaluate_filters(sc, sd):
    """Return dict of filter_name -> bool"""
    f = {}
    f['no_filter'] = True

    sc15 = get_post_entry_15m(sd)
    post9 = sc15[sc15['jst_min_fe'] >= T09].head(5)
    post9_3 = sc15[sc15['jst_min_fe'] >= T09].head(3)

    # EMA filters
    f['ema5_5of5'] = len(post9) >= 5 and (post9['close'] > post9['ema5']).all()
    f['ema10_5of5'] = len(post9) >= 5 and (post9['close'] > post9['ema10']).all()
    f['ema10_3of3'] = len(post9_3) >= 3 and (post9_3['close'] > post9_3['ema10']).all()
    f['ema20_5of5'] = len(post9) >= 5 and (post9['close'] > post9['ema20']).all()

    # C30 (09:00-09:30) bullish
    c30 = get_first30(sc)
    c30_bull = c30 is not None and c30.iloc[-1].close > c30.iloc[0].open
    c30_range = (c30['high'].max() - c30['low'].min()) / c30.iloc[0].open * 100 if c30 is not None else 0
    f['c30_bull'] = c30_bull
    f['c30_bull_wide'] = c30_bull and c30_range >= 0.3
    f['c30_strong'] = c30_bull and c30_range >= 0.5

    # Asia bullish
    asia = get_asia(sc)
    f['asia_bull'] = asia is not None and asia.iloc[-1].close > asia.iloc[0].open

    # Gap up
    prev_sess = sessions.get(sd - timedelta(days=1))
    if prev_sess is not None:
        prev_close = prev_sess.iloc[-1].close
        gap = (sc.iloc[0].open - prev_close) / prev_close * 100
        f['gap_up'] = gap > 0
        f['gap_up_strong'] = gap > 0.3
        f['gap_down'] = gap < 0
    else:
        f['gap_up'] = False
        f['gap_up_strong'] = False
        f['gap_down'] = False

    # Combined
    f['ema10_c30'] = f['ema10_5of5'] and f['c30_bull']
    f['ema10_asia'] = f['ema10_5of5'] and f['asia_bull']

    return f

# ─── EXIT + STOP COMPUTATION ─────────────────────────────────────────
# Exits
exit_defs = {
    'time_21': ('time', 21*60),
    'time_00': ('time', 24*60),
    'time_03': ('time', 27*60),
    'time_06': ('time', 30*60),
    'time_15': ('time', 39*60),  # next day 15:00
    'trail_03': ('trail', 0.3),
    'trail_05': ('trail', 0.5),
    'trail_10': ('trail', 1.0),
    'trail_15': ('trail', 1.5),
    'trail_20': ('trail', 2.0),
    'profit_1pct': ('profit', 1.0),
    'profit_2pct': ('profit', 2.0),
}
stop_defs = {
    'sl_03pct': 0.997,
    'sl_05pct': 0.995,
    'sl_1pct': 0.99,
    'sl_2pct': 0.98,
    'sl_3pct': 0.97,
    'sl_low': None,  # dynamic: below pre-entry low
}

def compute_exits(post, ep, entry_idx, sc, stop_type, stop_val, exit_type, exit_val):
    """
    post: DataFrame of rows after entry
    returns (exit_idx, exit_price, exit_reason) or None
    """
    highs = post['high'].values
    lows = post['low'].values
    closes = post['close'].values
    jst_arr = post['jst_min_fe'].values
    n = len(post)
    if n == 0:
        return None

    exit_idx = n - 1
    exit_price = closes[-1]
    exit_reason = 'close'

    # Stop price
    if stop_type == 'fixed':
        sp = ep * stop_val
    elif stop_type == 'low':
        sp = sc.loc[:entry_idx, 'low'].min() * 0.999  # just below pre-entry low
    else:
        sp = None

    # Check stop first
    if sp is not None:
        hit = np.where(lows <= sp)[0]
        if len(hit) > 0:
            ci = hit[0]
            if ci < exit_idx:
                exit_idx = ci
                exit_price = sp
                exit_reason = 'stop'

    # Check exits
    if exit_type == 'time':
        target = exit_val
        hit = np.where(jst_arr >= target)[0]
        if len(hit) > 0:
            ci = hit[0]
            if ci < exit_idx:
                exit_idx = ci
                exit_price = closes[ci]
                exit_reason = 'time'

    elif exit_type == 'trail':
        # Trail from running high
        cum_high = np.maximum.accumulate(highs[:exit_idx+1])
        pullback = (cum_high - lows[:exit_idx+1]) / cum_high * 100
        hit = np.where(pullback >= exit_val)[0]
        if len(hit) > 0:
            ci = hit[0]
            if ci < exit_idx:
                exit_idx = ci
                exit_price = closes[ci]
                exit_reason = 'trail'

    elif exit_type == 'profit':
        # Take profit at fixed % gain
        target = ep * (1 + exit_val / 100)
        hit = np.where(highs[:exit_idx+1] >= target)[0]
        if len(hit) > 0:
            ci = hit[0]
            if ci < exit_idx:
                exit_idx = ci
                exit_price = target
                exit_reason = 'profit'

    # Final exit
    if exit_idx >= n:
        exit_idx = n - 1
    exit_price = stop_price if exit_reason == 'stop' else closes[exit_idx]
    pnl = (exit_price - ep) / ep * 100

    return exit_idx, exit_price, exit_reason, pnl


# ─── MAIN LOOP ────────────────────────────────────────────────────────
print('\nBuilding all bullish trades...', flush=True)
trades = []
sess_count = 0

for sd, sc_list in sessions.items():
    sc = sc_list  # sorted DataFrame
    entries = compute_all_entries(sc, sd)
    if len(entries) == 0:
        continue
    filters = evaluate_filters(sc, sd)

    for er_name, (eidx, ep) in entries.items():
        # Entry time
        entry_jst = sc.loc[eidx, 'jst']

        # Post-entry data
        post = sc.iloc[eidx+1:].copy()
        if len(post) == 0:
            continue

        highs = post['high'].values
        lows = post['low'].values
        closes = post['close'].values
        jst_arr = post['jst_min_fe'].values
        n = len(post)

        # Pre-compute cum arrays for efficiency
        cum_high = np.maximum.accumulate(highs)
        n_n = len(highs)

        # For each stop type
        for st_name, st_val in stop_defs.items():
            # Determine stop price
            if st_val is not None:
                sp = ep * st_val
                stop_idx_limit = n
            elif st_name == 'sl_low':
                sp = sc.loc[:eidx, 'low'].min() * 0.999
                stop_idx_limit = n
            else:
                continue

            # Stop hit?
            stop_hit = np.where(lows <= sp)[0]
            si = stop_hit[0] if len(stop_hit) > 0 else n

            # For each exit type
            for ex_name, (ex_type, ex_val) in exit_defs.items():
                exit_idx = n - 1
                exit_reason = 'close'
                exit_price = closes[-1]

                # Stop check
                if si < exit_idx:
                    exit_idx = si
                    exit_price = sp
                    exit_reason = 'stop'

                # Time exit
                if ex_type == 'time':
                    target = float(ex_val)
                    hit = np.where(jst_arr >= target)[0]
                    if len(hit) > 0:
                        ci = hit[0]
                        if ci < exit_idx:
                            exit_idx = ci
                            exit_price = closes[ci]
                            exit_reason = 'time'

                # Trail exit
                elif ex_type == 'trail':
                    pullback = (cum_high[:exit_idx+1] - lows[:exit_idx+1]) / cum_high[:exit_idx+1] * 100
                    hit = np.where(pullback >= ex_val)[0]
                    if len(hit) > 0:
                        ci = hit[0]
                        if ci < exit_idx:
                            exit_idx = ci
                            exit_price = closes[ci]
                            exit_reason = 'trail'

                # Profit target
                elif ex_type == 'profit':
                    target_price = ep * (1 + ex_val / 100)
                    hit = np.where(highs[:exit_idx+1] >= target_price)[0]
                    if len(hit) > 0:
                        ci = hit[0]
                        if ci < exit_idx:
                            exit_idx = ci
                            exit_price = target_price
                            exit_reason = 'profit'

                if exit_idx >= n:
                    exit_idx = n - 1
                    exit_price = closes[exit_idx]
                pnl = (exit_price - ep) / ep * 100

                # For each filter
                for f_name, f_active in filters.items():
                    if not f_active:
                        continue
                    trades.append(dict(
                        sd=sd, entry=er_name, exit=ex_name, stop=st_name,
                        filter=f_name, pnl=round(pnl,2), reason=exit_reason,
                    ))

    sess_count += 1
    if sess_count % 200 == 0:
        print(f'  processed {sess_count} sessions, {len(trades):,} trades...', flush=True)

print(f'Total bullish trades: {len(trades):,}', flush=True)
df = pd.DataFrame(trades)

# ─── RESULTS ──────────────────────────────────────────────────────────
print('\n' + '='*80)
print('TOP 30 BULLISH COMBOS BY TOTAL PNL')
print('='*80)

grouped = df.groupby(['entry','exit','stop','filter']).agg(
    trades=('pnl','count'),
    wins=('pnl', lambda x: (x>0).sum()),
    wr=('pnl', lambda x: (x>0).sum()/len(x)*100),
    avg=('pnl','mean'),
    total=('pnl','sum'),
).reset_index()
grouped['avg'] = grouped['avg'].round(3)
grouped['total'] = grouped['total'].round(1)
grouped = grouped[grouped['trades'] >= 10].sort_values('total', ascending=False)

for _, r in grouped.head(30).iterrows():
    print(f'  {r["entry"]:<20s} / {r["exit"]:<10s} / {r["stop"]:<10s} / {r["filter"]:<16s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  tot={r["total"]:>+7.1f}R')

# Best WR combos with >50 trades
print('\n' + '='*80)
print('TOP 30 BULLISH COMBOS BY WIN RATE (min 50 trades)')
print('='*80)
wr_sorted = grouped[grouped['trades'] >= 50].sort_values('wr', ascending=False)
for _, r in wr_sorted.head(30).iterrows():
    print(f'  {r["entry"]:<20s} / {r["exit"]:<10s} / {r["stop"]:<10s} / {r["filter"]:<16s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  tot={r["total"]:>+7.1f}R')

# WR > 60% with positive total
print('\n' + '='*80)
print('COMBOS WITH WR > 60% AND POSITIVE TOTAL (min 50 trades)')
print('='*80)
wr60_pos = grouped[(grouped['wr'] > 60) & (grouped['total'] > 0) & (grouped['trades'] >= 50)].sort_values('total', ascending=False)
for _, r in wr60_pos.head(30).iterrows():
    print(f'  {r["entry"]:<20s} / {r["exit"]:<10s} / {r["stop"]:<10s} / {r["filter"]:<16s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  tot={r["total"]:>+7.1f}R')

# Sharpe-like (avg / std)
print('\n' + '='*80)
print('TOP 20 BY SHARPE-LIKE (avg/std, min 50 trades)')
print('='*80)
def sharpe_like(srs):
    if srs.std() == 0: return 0
    return srs.mean() / srs.std()

sharpe_grouped = df.groupby(['entry','exit','stop','filter']).agg(
    trades=('pnl','count'),
    wr=('pnl', lambda x: (x>0).sum()/len(x)*100),
    avg=('pnl','mean'),
    total=('pnl','sum'),
    sharpe=('pnl', sharpe_like),
).reset_index()
sharpe_grouped = sharpe_grouped[sharpe_grouped['trades'] >= 50].sort_values('sharpe', ascending=False)
for _, r in sharpe_grouped.head(20).iterrows():
    print(f'  {r["entry"]:<20s} / {r["exit"]:<10s} / {r["stop"]:<10s} / {r["filter"]:<16s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  tot={r["total"]:>+7.1f}R  S={r["sharpe"]:.3f}')

# Best combos year-by-year
print('\n' + '='*80)
print('YEAR-BY-YEAR: TOP 3 BULLISH COMBOS')
print('='*80)

def year_detail(df_combo, label):
    df_c = df_combo.copy()
    df_c['year'] = pd.Series(pd.to_datetime([str(s) for s in df_c['sd']])).dt.year.values
    print(f'\n{label}:')
    all_pos = True
    for yr, grp in df_c.groupby('year'):
        tot = grp['pnl'].sum()
        if tot <= 0: all_pos = False
        print(f'  {yr}: T={len(grp):>3d}  WR={(grp["pnl"]>0).mean()*100:>5.1f}%  '
              f'avg={grp["pnl"].mean():>+6.3f}%  tot={tot:>+7.1f}R')
    print(f'  All years positive: {all_pos}')
    return all_pos

for _, r in wr60_pos.sort_values('total', ascending=False).head(3).iterrows():
    combo = df
    for c in ['entry','exit','stop','filter']:
        combo = combo[combo[c] == r[c]]
    label = f'{r["entry"]} / {r["exit"]} / {r["stop"]} / {r["filter"]}'
    year_detail(combo, label)

# ─── EXPORT ──────────────────────────────────────────────────────────
print(f'\n\nSaving CSV...')
df.to_csv(OUT / 'bullish_optimization_v2.csv', index=False)
print(f'Saved: bullish_optimization_v2.csv ({len(df):,} rows)')
print(f'Done. {time.time()-t0:.1f}s', flush=True)
