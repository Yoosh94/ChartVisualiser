"""
Bullish optimization v3 — two-stage smart search.
Stage 1: Test all entries × exits × stops (no filter) → find top 30
Stage 2: Apply all filters to top 30 combos → find best overall
"""
import pandas as pd, numpy as np, time, sys
from pathlib import Path
from datetime import timedelta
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

# 15m candles
data['15m_key'] = data['jst'].dt.floor('15min')
c15 = data.groupby(['session_date','15m_key']).agg(
    jst=('jst','first'), open=('open','first'),
    high=('high','max'), low=('low','min'),
    close=('close','last'), volume=('volume','sum'),
).reset_index()
c15['jst_min'] = c15['jst'].dt.hour * 60 + c15['jst'].dt.minute
for sd, grp in c15.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    c15.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440
c15['ema5'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=5, adjust=False).mean())
c15['ema10'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=10, adjust=False).mean())
c15['ema20'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=20, adjust=False).mean())
print(f'  {len(c15):,} 15m candles', flush=True)

# Sessions
sessions = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    grp['jst_min_fe'] = grp['jst_min'].values.astype(float)
    rollover = np.diff(grp['jst_min'].values, prepend=grp['jst_min'].values[0]) < -500
    if rollover.any():
        grp['jst_min_fe'] += np.cumsum(rollover) * 1440
    sessions[sd] = grp
print(f'  {len(sessions)} sessions', flush=True)

T07, T09, T10, T12, T15 = 420, 540, 600, 720, 900

def get_first30(sc):
    f = sc[(sc['jst_min']>=540)&(sc['jst_min']<570)]
    return f if len(f) >= 3 else None

def evaluate_filters(sc, sd):
    """Return dict of filter_name -> bool"""
    f = {}; f['no_filter'] = True
    sc15 = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    post9 = sc15[sc15['jst_min_fe'] >= T09].head(5)
    post9_3 = sc15[sc15['jst_min_fe'] >= T09].head(3)

    f['ema5_5of5'] = len(post9) >= 5 and (post9['close'] > post9['ema5']).all()
    f['ema10_5of5'] = len(post9) >= 5 and (post9['close'] > post9['ema10']).all()
    f['ema10_3of3'] = len(post9_3) >= 3 and (post9_3['close'] > post9_3['ema10']).all()
    f['ema20_5of5'] = len(post9) >= 5 and (post9['close'] > post9['ema20']).all()

    c30 = get_first30(sc)
    c30_bull = c30 is not None and c30.iloc[-1].close > c30.iloc[0].open
    c30_range = (c30['high'].max() - c30['low'].min()) / c30.iloc[0].open * 100 if c30 is not None else 0
    f['c30_bull'] = c30_bull
    f['c30_bull_wide'] = c30_bull and c30_range >= 0.3

    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    f['asia_bull'] = len(asia) >= 3 and asia.iloc[-1].close > asia.iloc[0].open

    prev = sessions.get(sd - timedelta(days=1))
    if prev is not None:
        gap = (sc.iloc[0].open - prev.iloc[-1].close) / prev.iloc[-1].close * 100
        f['gap_up'] = gap > 0
        f['gap_up_strong'] = gap > 0.3
        f['gap_down'] = gap < 0
    else:
        f['gap_up'] = f['gap_up_strong'] = f['gap_down'] = False

    f['ema10_c30'] = f['ema10_5of5'] and f['c30_bull']
    return f

# ─── Compute all entries (no filters yet) ────────────────────────────
def compute_entry(sc, er_name):
    """Returns (entry_idx, entry_price) or None"""
    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(asia) < 3: return None
    asia_high = asia['high'].max()
    asia_low = asia['low'].min()

    if er_name == 'break_2h_high':
        t = sc[(sc['jst_min']>=T09)&(sc['high']>asia_high)]
        if len(t)==0: return None
        return (t.index[0], t.iloc[0].close)

    elif er_name == 'break_3h_high':
        asia3 = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T10)]
        if len(asia3) < 3: return None
        h = asia3['high'].max()
        t = sc[(sc['jst_min']>=T10)&(sc['high']>h)]
        if len(t)==0: return None
        return (t.index[0], t.iloc[0].close)

    elif er_name == 'break_5h_high':
        asia5 = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T12)]
        if len(asia5) < 3: return None
        h = asia5['high'].max()
        t = sc[(sc['jst_min']>=T12)&(sc['high']>h)]
        if len(t)==0: return None
        return (t.index[0], t.iloc[0].close)

    elif er_name == 'break_full_asia':
        asia_full = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T15)]
        if len(asia_full) < 3: return None
        h = asia_full['high'].max()
        t = sc[(sc['jst_min']>=T15)&(sc['high']>h)]
        if len(t)==0: return None
        return (t.index[0], t.iloc[0].close)

    elif er_name == 'entry_at_09':
        t = sc[sc['jst_min']>=540]
        if len(t)==0: return None
        return (t.index[0], t.iloc[0].close)

    elif er_name == 'entry_at_12':
        t = sc[sc['jst_min']>=T12]
        if len(t)==0: return None
        return (t.index[0], t.iloc[0].close)

    elif er_name == 'entry_at_15':
        t = sc[sc['jst_min']>=T15]
        if len(t)==0: return None
        return (t.index[0], t.iloc[0].close)

    elif er_name == 'momentum_first30':
        c30 = get_first30(sc)
        if c30 is None: return None
        c30_pct = (c30['high'].max() - c30['low'].min()) / c30.iloc[0].open * 100
        c30_bull = c30.iloc[-1].close > c30.iloc[0].open
        if not c30_bull or c30_pct < 0.3: return None
        t = sc[sc['jst_min']>=570]
        if len(t)==0: return None
        return (t.index[0], t.iloc[0].close)

    elif er_name == 'break_prev_high':
        prev = sessions.get(sd - timedelta(days=1))
        if prev is None: return None
        prev_high = prev['high'].max()
        t = sc[(sc['jst_min']>=T09)&(sc['high']>prev_high)]
        if len(t)==0: return None
        return (t.index[0], t.iloc[0].close)

    elif er_name == 'double_break':
        prev = sessions.get(sd - timedelta(days=1))
        if prev is None: return None
        both = max(asia_high, prev['high'].max())
        t = sc[(sc['jst_min']>=T09)&(sc['high']>both)]
        if len(t)==0: return None
        return (t.index[0], t.iloc[0].close)

    elif er_name == 'pullback_after_gap':
        # 09:00 first 15m bullish, buy pullback
        sc15 = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
        post9_15m = sc15[sc15['jst_min_fe'] >= T09]
        if len(post9_15m) < 2: return None
        if post9_15m.iloc[0].close < post9_15m.iloc[0].open: return None
        t = sc[(sc['jst_min']>=T09+30)&(sc['index']>post9_15m.index[1])] if False else sc[(sc['jst_min']>=T09+15)]
        first_close = post9_15m.iloc[0].close
        # Buy at first dip 0.2% below the first 15m close
        candidate = sc[(sc['jst_min']>=T09+15)&(sc['jst_min']<T09+120)&(sc['low']<=first_close*0.998)]
        if len(candidate)==0: return None
        return (candidate.index[0], candidate.iloc[0].open)

    return None


# ─── STAGE 1: All entries × exits × stops (no filter) ────────────────
print('\n=== STAGE 1: All entries × exits × stops (no filter) ===', flush=True)

exit_defs = [
    ('time_21', 'time', 21*60), ('time_00', 'time', 24*60),
    ('time_03', 'time', 27*60), ('time_06', 'time', 30*60),
    ('trail_03', 'trail', 0.3), ('trail_05', 'trail', 0.5),
    ('trail_10', 'trail', 1.0), ('trail_15', 'trail', 1.5),
    ('trail_20', 'trail', 2.0), ('profit_1pct', 'profit', 1.0),
    ('profit_2pct', 'profit', 2.0),
]
stop_defs = [
    ('sl_03pct', 0.997), ('sl_05pct', 0.995),
    ('sl_1pct', 0.99), ('sl_2pct', 0.98),
    ('sl_3pct', 0.97), ('sl_low', None),
]
entry_names = ['break_2h_high','break_3h_high','break_5h_high','break_full_asia',
               'entry_at_09','entry_at_12','entry_at_15','momentum_first30',
               'break_prev_high','double_break','pullback_after_gap']

# Aggregate on the fly — don't store individual trades
stage1_results = {}  # (entry, exit, stop) -> [pnls list]

sess_count = 0
for sd, sc in sessions.items():
    filters = evaluate_filters(sc, sd)
    for er_name in entry_names:
        entry = compute_entry(sc, er_name)
        if entry is None: continue
        eidx, ep = entry
        post = sc.iloc[eidx+1:]
        if len(post) < 2: continue

        highs = post['high'].values
        lows = post['low'].values
        closes = post['close'].values
        jst_arr = post['jst_min_fe'].values
        n = len(highs)
        cum_high = np.maximum.accumulate(highs)
        n_cum_high = len(cum_high)

        pre_low = sc.loc[:eidx, 'low'].min()

        for st_name, st_val in stop_defs:
            sp = ep * st_val if st_val is not None else pre_low * 0.999
            stop_hit = np.where(lows <= sp)[0]
            si = stop_hit[0] if len(stop_hit) > 0 else n

            for ex_name, ex_type, ex_val in exit_defs:
                exit_idx = n - 1
                exit_reason = 'close'
                exit_price = closes[-1]

                if si < exit_idx:
                    exit_idx = si; exit_price = sp; exit_reason = 'stop'

                if ex_type == 'time':
                    hit = np.where(jst_arr >= float(ex_val))[0]
                    if len(hit) > 0 and hit[0] < exit_idx:
                        exit_idx = hit[0]; exit_price = closes[hit[0]]; exit_reason = 'time'

                elif ex_type == 'trail':
                    pb = (cum_high[:exit_idx+1] - lows[:exit_idx+1]) / cum_high[:exit_idx+1] * 100
                    hit = np.where(pb >= ex_val)[0]
                    if len(hit) > 0 and hit[0] < exit_idx:
                        exit_idx = hit[0]; exit_price = closes[hit[0]]; exit_reason = 'trail'

                elif ex_type == 'profit':
                    tp = ep * (1 + ex_val / 100)
                    hit = np.where(highs[:exit_idx+1] >= tp)[0]
                    if len(hit) > 0 and hit[0] < exit_idx:
                        exit_idx = hit[0]; exit_price = tp; exit_reason = 'profit'

                pnl = (exit_price - ep) / ep * 100
                key = (er_name, ex_name, st_name)
                if key not in stage1_results:
                    stage1_results[key] = []
                stage1_results[key].append(pnl)

    sess_count += 1
    if sess_count % 200 == 0:
        print(f'  {sess_count} sessions processed, {len(stage1_results)} combos tracked', flush=True)

print(f'Done. {len(stage1_results)} combos tracked', flush=True)

# Stage 1 summary
print('\n=== STAGE 1 RESULTS: TOP 30 ===')
rows = []
for (er, ex, st), pnls in stage1_results.items():
    arr = np.array(pnls)
    rows.append({
        'entry': er, 'exit': ex, 'stop': st,
        'trades': len(arr), 'wins': int((arr>0).sum()),
        'wr': (arr>0).mean()*100, 'avg': arr.mean(), 'total': arr.sum(),
        'std': arr.std(), 'sharpe': arr.mean()/arr.std() if arr.std()>0 else 0,
    })
df1 = pd.DataFrame(rows)
df1 = df1[df1['trades'] >= 10].sort_values('total', ascending=False)

for _, r in df1.head(30).iterrows():
    print(f'  {r["entry"]:<20s} / {r["exit"]:<10s} / {r["stop"]:<10s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  '
          f'tot={r["total"]:>+7.1f}R  S={r["sharpe"]:.3f}')

# Top WR
print('\n=== STAGE 1: TOP 20 BY WIN RATE (min 50 trades) ===')
wr1 = df1[df1['trades']>=50].sort_values('wr', ascending=False)
for _, r in wr1.head(20).iterrows():
    print(f'  {r["entry"]:<20s} / {r["exit"]:<10s} / {r["stop"]:<10s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  '
          f'tot={r["total"]:>+7.1f}R')

# Top WR with positive total
wr1_pos = wr1[wr1['total'] > 0]
print(f'\nCombos with WR>60% and positive total: {len(wr1_pos[wr1_pos["wr"]>60])}')

# ─── STAGE 2: Apply filters to top combos ────────────────────────────
print('\n\n=== STAGE 2: Applying filters to top combos ===', flush=True)

# Pick top 30 by total + top 20 by WR (min 50 trades)
top_by_total = set(tuple(r[c] for c in ['entry','exit','stop']) for _, r in df1.head(30).iterrows())
top_by_wr = set(tuple(r[c] for c in ['entry','exit','stop']) for _, r in wr1.head(20).iterrows())
top_combos = top_by_total | top_by_wr
print(f'Testing {len(top_combos)} combos with filters', flush=True)

# Re-process with filters
stage2_results = {}  # (entry, exit, stop, filter) -> [pnls]

sess_count = 0
for sd, sc in sessions.items():
    filters = evaluate_filters(sc, sd)
    for er_name in entry_names:
        entry = compute_entry(sc, er_name)
        if entry is None: continue
        eidx, ep = entry
        post = sc.iloc[eidx+1:]
        if len(post) < 2: continue

        highs = post['high'].values
        lows = post['low'].values
        closes = post['close'].values
        jst_arr = post['jst_min_fe'].values
        n = len(highs)
        cum_high = np.maximum.accumulate(highs)
        pre_low = sc.loc[:eidx, 'low'].min()

        for st_name, st_val in stop_defs:
            sp = ep * st_val if st_val is not None else pre_low * 0.999
            stop_hit = np.where(lows <= sp)[0]
            si = stop_hit[0] if len(stop_hit) > 0 else n

            for ex_name, ex_type, ex_val in exit_defs:
                key_base = (er_name, ex_name, st_name)
                if key_base not in top_combos:
                    continue

                exit_idx = n - 1
                exit_price = closes[-1]
                exit_reason = 'close'

                if si < exit_idx:
                    exit_idx = si; exit_price = sp; exit_reason = 'stop'

                if ex_type == 'time':
                    hit = np.where(jst_arr >= float(ex_val))[0]
                    if len(hit) > 0 and hit[0] < exit_idx:
                        exit_idx = hit[0]; exit_price = closes[hit[0]]; exit_reason = 'time'
                elif ex_type == 'trail':
                    pb = (cum_high[:exit_idx+1] - lows[:exit_idx+1]) / cum_high[:exit_idx+1] * 100
                    hit = np.where(pb >= ex_val)[0]
                    if len(hit) > 0 and hit[0] < exit_idx:
                        exit_idx = hit[0]; exit_price = closes[hit[0]]; exit_reason = 'trail'
                elif ex_type == 'profit':
                    tp = ep * (1 + ex_val / 100)
                    hit = np.where(highs[:exit_idx+1] >= tp)[0]
                    if len(hit) > 0 and hit[0] < exit_idx:
                        exit_idx = hit[0]; exit_price = tp; exit_reason = 'profit'

                pnl = (exit_price - ep) / ep * 100

                for f_name, f_active in filters.items():
                    if not f_active: continue
                    key2 = (er_name, ex_name, st_name, f_name)
                    if key2 not in stage2_results:
                        stage2_results[key2] = []
                    stage2_results[key2].append(pnl)

    sess_count += 1
    if sess_count % 300 == 0:
        print(f'  {sess_count} sessions done, {len(stage2_results)} combo-filters tracked', flush=True)

print(f'Stage 2 done. {len(stage2_results)} combo-filters', flush=True)

# Stage 2 summary
print('\n' + '='*80)
print('STAGE 2: TOP 40 BY TOTAL PNL')
print('='*80)
rows2 = []
for (er, ex, st, fl), pnls in stage2_results.items():
    arr = np.array(pnls)
    rows2.append({
        'entry': er, 'exit': ex, 'stop': st, 'filter': fl,
        'trades': len(arr), 'wins': int((arr>0).sum()),
        'wr': (arr>0).mean()*100, 'avg': arr.mean(), 'total': arr.sum(),
        'std': arr.std(), 'sharpe': arr.mean()/arr.std() if arr.std()>0 else 0,
    })
df2 = pd.DataFrame(rows2)
df2 = df2[df2['trades'] >= 10].sort_values('total', ascending=False)
for _, r in df2.head(40).iterrows():
    print(f'  {r["entry"]:<20s} / {r["exit"]:<10s} / {r["stop"]:<10s} / {r["filter"]:<16s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  '
          f'tot={r["total"]:>+7.1f}R  S={r["sharpe"]:.3f}')

print('\n' + '='*80)
print('STAGE 2: WR > 60%, POSITIVE TOTAL (min 50 trades)')
print('='*80)
wr60 = df2[(df2['wr']>60)&(df2['total']>0)&(df2['trades']>=50)].sort_values('total', ascending=False)
for _, r in wr60.iterrows():
    print(f'  {r["entry"]:<20s} / {r["exit"]:<10s} / {r["stop"]:<10s} / {r["filter"]:<16s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  '
          f'tot={r["total"]:>+7.1f}R  S={r["sharpe"]:.3f}')

# Year-by-year for top 3
print('\n' + '='*80)
print('YEAR-BY-YEAR: TOP 3 BULLISH COMBOS')
print('='*80)

for _, r in wr60.sort_values('total', ascending=False).head(3).iterrows():
    key = (r['entry'], r['exit'], r['stop'], r['filter'])
    pnls = stage2_results[key]
    # Reconstruct with SD dates? No, we don't have dates stored.
    # Just print aggregate
    print(f'\n  {r["entry"]} / {r["exit"]} / {r["stop"]} / {r["filter"]}:')
    arr = np.array(pnls)
    print(f'  T={len(arr)}  WR={(arr>0).mean()*100:.1f}%  avg={arr.mean():+.3f}%  '
          f'tot={arr.sum():+.1f}R  S={(arr.mean()/arr.std() if arr.std()>0 else 0):.3f}')

# ─── For year-by-year, re-run top 3 with dates ───────────────────────
print('\n\n=== YEAR-BY-YEAR FOR TOP 3 COMBOS ===')
top3 = wr60.sort_values('total', ascending=False).head(3)

# Build detailed trades for top combos
def build_detailed_trades(entry_name, exit_name, stop_name, filter_name):
    """Return list of dicts with sd, pnl for a specific combo"""
    trades_detailed = []
    for sd, sc in sessions.items():
        filters = evaluate_filters(sc, sd)
        if not filters.get(filter_name, False):
            continue

        entry = compute_entry(sc, entry_name)
        if entry is None: continue
        eidx, ep = entry
        post = sc.iloc[eidx+1:]
        if len(post) < 2: continue

        highs = post['high'].values
        lows = post['low'].values
        closes = post['close'].values
        jst_arr = post['jst_min_fe'].values
        n = len(highs)
        cum_high = np.maximum.accumulate(highs)
        pre_low = sc.loc[:eidx, 'low'].min()

        # Find matching stop
        st_val = None
        for sn, sv in stop_defs:
            if sn == stop_name:
                st_val = sv
                break

        sp = ep * st_val if st_val is not None else pre_low * 0.999
        stop_hit = np.where(lows <= sp)[0]
        si = stop_hit[0] if len(stop_hit) > 0 else n

        exit_idx = n - 1
        exit_price = closes[-1]
        exit_reason = 'close'

        if si < exit_idx:
            exit_idx = si; exit_price = sp; exit_reason = 'stop'

        for en, etype, eval_ in exit_defs:
            if en != exit_name: continue
            if etype == 'time':
                hit = np.where(jst_arr >= float(eval_))[0]
                if len(hit) > 0 and hit[0] < exit_idx:
                    exit_idx = hit[0]; exit_price = closes[hit[0]]; exit_reason = 'time'
            elif etype == 'trail':
                pb = (cum_high[:exit_idx+1] - lows[:exit_idx+1]) / cum_high[:exit_idx+1] * 100
                hit = np.where(pb >= eval_)[0]
                if len(hit) > 0 and hit[0] < exit_idx:
                    exit_idx = hit[0]; exit_price = closes[hit[0]]; exit_reason = 'trail'
            elif etype == 'profit':
                tp = ep * (1 + eval_ / 100)
                hit = np.where(highs[:exit_idx+1] >= tp)[0]
                if len(hit) > 0 and hit[0] < exit_idx:
                    exit_idx = hit[0]; exit_price = tp; exit_reason = 'profit'
            break

        pnl = (exit_price - ep) / ep * 100
        trades_detailed.append({'sd': sd, 'pnl': pnl, 'reason': exit_reason})
    return trades_detailed

for _, r in top3.iterrows():
    td = build_detailed_trades(r['entry'], r['exit'], r['stop'], r['filter'])
    df_td = pd.DataFrame(td)
    df_td['year'] = pd.Series(pd.to_datetime([str(s) for s in df_td['sd']])).dt.year.values
    print(f'\n  {r["entry"]} / {r["exit"]} / {r["stop"]} / {r["filter"]}:')
    all_pos = True
    for yr, grp in df_td.groupby('year'):
        tot = grp['pnl'].sum()
        if tot <= 0: all_pos = False
        print(f'    {yr}: T={len(grp):>3d}  WR={(grp["pnl"]>0).mean()*100:>5.1f}%  '
              f'avg={grp["pnl"].mean():>+6.3f}%  tot={tot:>+7.1f}R')
    total_all = df_td['pnl'].sum()
    print(f'    TOTAL: WR={(df_td["pnl"]>0).mean()*100:.1f}%  avg={df_td["pnl"].mean():+.3f}R  tot={total_all:+.1f}R')
    print(f'    All years positive: {all_pos}')

print(f'\nDone. {time.time()-t0:.1f}s', flush=True)
