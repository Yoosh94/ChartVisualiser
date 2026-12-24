"""
Bullish — NO look-ahead bias. All filters must be knowable at entry time.
Test entry_at_09 (buy at 09:00 open) with pre-09:00 filters only.
"""
import pandas as pd, numpy as np, time, sys, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')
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
print(f'  {len(data):,} rows', flush=True)

# Sessions
sessions = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    grp['jst_min_fe'] = grp['jst_min'].values.astype(float)
    rollover = np.diff(grp['jst_min'].values, prepend=grp['jst_min'].values[0]) < -500
    if rollover.any():
        grp['jst_min_fe'] += np.cumsum(rollover) * 1440
    sessions[sd] = grp

T07, T09, T0930, T15 = 420, 540, 570, 900

# ─── PRE-09:00 FILTERS (all knowable before entry) ─────────────────
def get_filters(sc, sd):
    """Return dict of filters detectable before 09:00 JST"""
    f = {}
    f['no_filter'] = True

    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    f['asia_bull'] = len(asia) >= 3 and asia.iloc[-1].close > asia.iloc[0].open
    f['asia_bear'] = len(asia) >= 3 and asia.iloc[-1].close < asia.iloc[0].open

    if len(asia) >= 3:
        asia_rng = (asia['high'].max() - asia['low'].min()) / asia.iloc[0].open * 100
        f['asia_wide'] = asia_rng >= 0.5
        f['asia_very_wide'] = asia_rng >= 1.0

    # Gap analysis
    prev = sessions.get(sd - timedelta(days=1))
    if prev is not None:
        prev_close = prev.iloc[-1].close
        gap = (sc.iloc[0].open - prev_close) / prev_close * 100
        f['gap_up'] = gap > 0
        f['gap_up_05'] = gap > 0.5
        f['gap_up_03'] = gap > 0.3
        f['gap_down'] = gap < 0
        f['gap_down_05'] = gap < -0.5

        # Prev session directions
        prev_ret = (prev.iloc[-1].close - prev.iloc[0].open) / prev.iloc[0].open * 100
        f['prev_bull'] = prev_ret > 0
        f['prev_bear'] = prev_ret < 0
        f['prev_down_1pct'] = prev_ret < -1.0  # prev was a waterfall day
        f['prev_up_1pct'] = prev_ret > 1.0

    # Combined pre-09:00 filters
    f['asia_bull_gap_up'] = f.get('asia_bull', False) and f.get('gap_up', False)
    f['asia_bull_wide_up'] = f.get('asia_bull', False) and f.get('asia_wide', False) and f.get('gap_up', False)
    f['prev_down_asia_bull'] = f.get('prev_down_1pct', False) and f.get('asia_bull', False)
    f['gap_up_asia_wide'] = f.get('gap_up_03', False) and f.get('asia_wide', False)

    return f

# ─── ENTRY: at 09:00 JST open ──────────────────────────────────────
def entry_at_09(sc, sd):
    t = sc[sc['jst_min'] >= 540]
    if len(t) == 0: return None
    return (t.index[0], t.iloc[0].close)

# ─── ENTRY: at break of Asia high after 09:00 ─────────────────────
def break_asia_high(sc, sd):
    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(asia) < 3: return None
    ah = asia['high'].max()
    t = sc[(sc['jst_min']>=T09)&(sc['high']>ah)]
    if len(t) == 0: return None
    return (t.index[0], t.iloc[0].open)

# ─── ENTRY: at 09:30 close (using only pre-09:30 data for filter) ─
def entry_at_0930_open(sc, sd):
    """Enter at 09:30 1-min open if we decide at that point"""
    c30_data = sc[(sc['jst_min']>=540)&(sc['jst_min']<570)]
    if len(c30_data) < 3: return None
    c30_bull = c30_data.iloc[-1].close > c30_data.iloc[0].open
    if c30_bull:
        t = sc[sc['jst_min'] >= 570]
        if len(t) > 0: return (t.index[0], t.iloc[0].open)
    return None

# ─── Strategy test ─────────────────────────────────────────────────
stop_map = {'sl_03pct':0.997, 'sl_05pct':0.995, 'sl_1pct':0.99, 'sl_2pct':0.98, 'sl_3pct':0.97}
exit_min_map = {'time_21':21*60, 'time_00':24*60, 'time_03':27*60, 'time_06':30*60}
trail_map = {'trail_05':0.5, 'trail_10':1.0, 'trail_15':1.5, 'trail_20':2.0}

entry_funcs = [
    ('entry_at_09', entry_at_09),
    ('break_asia_high', break_asia_high),
    ('entry_at_0930', entry_at_0930_open),
]
exits = list(exit_min_map.keys()) + list(trail_map.keys())
stops = list(stop_map.keys())

print('\n=== BULLISH (NO LOOK-AHEAD) FULL MATRIX ===', flush=True)

results = {}  # (entry, exit, stop, filter) -> pnls list
sess_count = 0

for sd, sc in sessions.items():
    filters = get_filters(sc, sd)

    for ename, efunc in entry_funcs:
        entry = efunc(sc, sd)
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

        for st_name, st_val in stop_map.items():
            sp = ep * st_val
            stop_hit = np.where(lows <= sp)[0]
            si = stop_hit[0] if len(stop_hit) > 0 else n

            for ex_name in exits:
                exit_idx = n - 1; exit_price = closes[-1]; exit_reason = 'close'

                if si < exit_idx:
                    exit_idx = si; exit_price = sp; exit_reason = 'stop'

                if ex_name in exit_min_map:
                    target = exit_min_map[ex_name]
                    hit = np.where(jst_arr >= float(target))[0]
                    if len(hit) > 0 and hit[0] < exit_idx:
                        exit_idx = hit[0]; exit_price = closes[hit[0]]; exit_reason = 'time'

                elif ex_name in trail_map:
                    tp = trail_map[ex_name]
                    pb = (cum_high[:exit_idx+1] - lows[:exit_idx+1]) / cum_high[:exit_idx+1] * 100
                    hit = np.where(pb >= tp)[0]
                    if len(hit) > 0 and hit[0] < exit_idx:
                        exit_idx = hit[0]; exit_price = closes[hit[0]]; exit_reason = 'trail'

                pnl = (exit_price - ep) / ep * 100

                for fname, factive in filters.items():
                    if not factive: continue
                    key = (ename, ex_name, st_name, fname)
                    if key not in results: results[key] = []
                    results[key].append(pnl)

    sess_count += 1
    if sess_count % 400 == 0:
        print(f'  {sess_count} sessions, {len(results)} keys', flush=True)

print(f'Done. {len(results)} combos', flush=True)

# Analyze
print('\n' + '='*80)
print('TOP 40 BY TOTAL PNL (min 30 trades)')
print('='*80)
rows = []
for key, pnls in results.items():
    arr = np.array(pnls)
    if len(arr) < 30: continue
    rows.append({'entry':key[0],'exit':key[1],'stop':key[2],'filter':key[3],
                 'trades':len(arr),'wins':int((arr>0).sum()),
                 'wr':(arr>0).mean()*100,'avg':arr.mean(),'total':arr.sum(),
                 'sharpe':arr.mean()/arr.std() if arr.std()>0 else 0})
df = pd.DataFrame(rows).sort_values('total', ascending=False)
for _, r in df.head(40).iterrows():
    print(f'  {r["entry"]:<20s} / {r["exit"]:<10s} / {r["stop"]:<10s} / {r["filter"]:<20s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  '
          f'tot={r["total"]:>+7.1f}R')

print('\n' + '='*80)
print('BY WIN RATE > 60% (min 50 trades, positive total)')
print('='*80)
wr60 = df[(df['wr']>60)&(df['trades']>=50)&(df['total']>0)].sort_values('total', ascending=False)
for _, r in wr60.iterrows():
    print(f'  {r["entry"]:<20s} / {r["exit"]:<10s} / {r["stop"]:<10s} / {r["filter"]:<20s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  '
          f'tot={r["total"]:>+7.1f}R')

print('\n' + '='*80)
print('BY SHARPE (min 50 trades)')
print('='*80)
sharpe_rows = sorted(rows, key=lambda r: r['sharpe'], reverse=True)
for r in sharpe_rows[:20]:
    if r['trades'] < 50: continue
    print(f'  {r["entry"]:<20s} / {r["exit"]:<10s} / {r["stop"]:<10s} / {r["filter"]:<20s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  '
          f'tot={r["total"]:>+7.1f}R  S={r["sharpe"]:.3f}')

print(f'\nTotal combos: {len(results)}')
print(f'Done. {time.time()-t0:.1f}s', flush=True)
