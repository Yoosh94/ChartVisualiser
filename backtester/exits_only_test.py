"""
Quick test — all exit types, one entry (break_asia_high), sl_2pct, no filter.
Focus on finding which exit gives best R/R for bullish Asia entries.
"""
import pandas as pd, numpy as np, time, sys, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')
sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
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
data['session_date'] = data['jst_date'].astype(object)
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)
data['jst_min_fe'] = data['jst_min'].astype(float)
# Fix rollover
for sd, grp in data.groupby('session_date'):
    idxs = grp.index
    vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    if roll.any():
        data.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440
print(f'  {len(data):,} rows', flush=True)

# Only need sessions dict for pre-session data
T07, T09 = 420, 540

# ─── Entry: break above Asia high after 09:00 ───────────────────────
# For each session, compute entry and post arrays
entries = []
for sd, grp in data.groupby('session_date'):
    sc = grp.sort_values('jst_min_fe').reset_index(drop=True)
    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(asia) < 3: continue
    asia_high = asia['high'].max()
    t = sc[(sc['jst_min']>=T09)&(sc['high']>asia_high)]
    if len(t) == 0: continue
    eidx = t.index[0]
    ep = t.iloc[0].open
    entries.append({'sd':sd, 'eidx':eidx, 'ep':ep, 'sc':sc})
print(f'{len(entries)} break_asia_high entries', flush=True)

# ─── For each entry, compute all possible exit outcomes ─────────────
# Will store results as: {exit_name: pnls_list}
exit_results = {}

def add_exit(name, pnl):
    if name not in exit_results: exit_results[name] = []
    exit_results[name].append(pnl)

n_trades = len(entries)
sess_count = 0

for ent in entries:
    sd, eidx, ep, sc = ent['sd'], ent['eidx'], ent['ep'], ent['sc']
    post = sc.iloc[eidx+1:].reset_index(drop=True)
    if len(post) < 2: continue

    highs = post['high'].values
    lows = post['low'].values
    closes = post['close'].values
    jst_arr = post['jst_min_fe'].values
    n = len(highs)
    if n == 0: continue

    # Pre-compute arrays for efficiency
    cum_high = np.maximum.accumulate(highs)
    cum_low_from_high = (cum_high - lows) / cum_high * 100  # pullback % from high
    pre_low = sc.loc[:eidx, 'low'].min()
    sp_2pct = ep * 0.98
    sp_3pct = ep * 0.97
    sel_idx = n - 1  # default last bar

    # Find stop hit indices once
    stop_2pct_hit = np.where(lows <= sp_2pct)[0]
    si_2 = stop_2pct_hit[0] if len(stop_2pct_hit) > 0 else n
    stop_3pct_hit = np.where(lows <= sp_3pct)[0]
    si_3 = stop_3pct_hit[0] if len(stop_3pct_hit) > 0 else n

    # For each exit type, find the first index and compute PnL
    def calc_pnl(si, ex_type, ex_val):
        exit_idx = n - 1
        exit_reason = 'close'

        if si < exit_idx:
            exit_idx = si; exit_reason = 'stop'

        if ex_type == 'time':
            target = float(ex_val * 60)
            hit = np.where(jst_arr >= target)[0]
            if len(hit) > 0 and hit[0] < exit_idx:
                exit_idx = hit[0]; exit_reason = 'time'

        elif ex_type == 'trail':
            hit = np.where(cum_low_from_high[:exit_idx+1] >= ex_val)[0]
            if len(hit) > 0 and hit[0] < exit_idx:
                exit_idx = hit[0]; exit_reason = 'trail'

        elif ex_type == 'trail_nc':
            hit = np.where(cum_low_from_high >= ex_val)[0]
            if len(hit) > 0:
                exit_idx = hit[0]; exit_reason = 'trail'
            else:
                exit_idx = n - 1; exit_reason = 'close'

        elif ex_type == 'time_trail':
            t_min, tr_val = ex_val
            target = float(t_min * 60)
            ti = np.where(jst_arr >= target)[0]
            time_idx = ti[0] if len(ti) > 0 else exit_idx
            trail_idx = np.where(cum_low_from_high[:time_idx+1] >= tr_val)[0]
            trail_idx = trail_idx[0] if len(trail_idx) > 0 else time_idx
            if trail_idx < exit_idx:
                exit_idx = trail_idx; exit_reason = 'trail'
            elif time_idx < exit_idx:
                exit_idx = time_idx; exit_reason = 'time'

        elif ex_type == 'profit':
            tp = ep * (1 + ex_val / 100)
            hit = np.where(highs[:exit_idx+1] >= tp)[0]
            if len(hit) > 0 and hit[0] < exit_idx:
                exit_idx = hit[0]; exit_reason = 'profit'

        elif ex_type == 'breakeven':
            hit = np.where(highs[:exit_idx+1] >= ep)[0]
            if len(hit) > 0:
                exit_idx = hit[0]; exit_reason = 'breakeven'

        elif ex_type == 'rr_target':
            # Exit at 2R profit (where R = stop distance)
            r_dist = (ep - sp_2pct) / ep
            tp = ep * (1 + r_dist * ex_val)
            hit = np.where(highs[:exit_idx+1] >= tp)[0]
            if len(hit) > 0 and hit[0] < exit_idx:
                exit_idx = hit[0]; exit_reason = f'{ex_val:.1f}R'

        exit_price = sp_2pct if exit_reason == 'stop' else closes[min(exit_idx, n-1)]
        pnl = (exit_price - ep) / ep * 100
        return pnl

    # All exits to test
    test_exits = []

    # Time exits
    for h in [15, 18, 21, 0, 3, 6]:
        test_exits.append((f'time_{h:02d}h', 'time', h))

    # Trailing exits
    for pct in [0.3, 0.5, 0.8, 1.0, 1.5, 2.0, 3.0]:
        test_exits.append((f'trail_{pct:.1f}pct'.replace('.','_'), 'trail', pct))

    # Trail no cap (hold until trail triggers)
    for pct in [1.0, 1.5, 2.0]:
        test_exits.append((f'trail_{pct:.1f}pct_nocap'.replace('.','_'), 'trail_nc', pct))

    # Profit targets
    for pct in [0.5, 1.0, 1.5, 2.0, 3.0]:
        test_exits.append((f'profit_{pct:.1f}pct'.replace('.','_'), 'profit', pct))

    # Time + trail combos
    for h in [6, 12, 18, 24]:
        test_exits.append((f'time_{h}h_trail_1pct', 'time_trail', (h, 1.0)))

    # RR targets
    for r in [1.0, 1.5, 2.0, 3.0]:
        test_exits.append((f'{r:.1f}R_target', 'rr_target', r))

    # Breakeven
    test_exits.append(('breakeven', 'breakeven', 0))

    # Compute for both stops
    for name, ex_type, ex_val in test_exits:
        pnl_2 = calc_pnl(si_2, ex_type, ex_val)
        add_exit(f'{name}_sl2pct', pnl_2)
        pnl_3 = calc_pnl(si_3, ex_type, ex_val)
        add_exit(f'{name}_sl3pct', pnl_3)

    sess_count += 1
    if sess_count % 300 == 0:
        print(f'  {sess_count}/{n_trades}', flush=True)

print(f'Total: {sess_count} trades, {len(exit_results)} exits', flush=True)

# ─── RESULTS ──────────────────────────────────────────────────────────
print('\n' + '='*80)
print('ALL EXITS RANKED BY TOTAL PNL (min 300 trades)')
print('='*80)
rows = []
for name, pnls in exit_results.items():
    arr = np.array(pnls)
    if len(arr) < 300: continue
    rows.append({'exit':name, 'trades':len(arr), 'wins':int((arr>0).sum()),
                 'wr':(arr>0).mean()*100, 'avg':arr.mean(), 'total':arr.sum(),
                 'std':arr.std(), 'sharpe':arr.mean()/arr.std() if arr.std()>0 else 0})

df = pd.DataFrame(rows).sort_values('total', ascending=False)
for _, r in df.head(40).iterrows():
    print(f'  {r["exit"]:<30s}  T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  '
          f'avg={r["avg"]:>+6.3f}%  tot={r["total"]:>+7.1f}R  S={r["sharpe"]:.3f}')

print('\n' + '='*80)
print('TOP 20 BY WIN RATE')
print('='*80)
wr_sort = df.sort_values('wr', ascending=False)
for _, r in wr_sort.head(20).iterrows():
    print(f'  {r["exit"]:<30s}  T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  '
          f'avg={r["avg"]:>+6.3f}%  tot={r["total"]:>+7.1f}R')

print('\n' + '='*80)
print('TOP 20 BY SHARPE')
print('='*80)
sharpe_sort = df.sort_values('sharpe', ascending=False)
for _, r in sharpe_sort.head(20).iterrows():
    print(f'  {r["exit"]:<30s}  T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  '
          f'avg={r["avg"]:>+6.3f}%  tot={r["total"]:>+7.1f}R  S={r["sharpe"]:.3f}')

print(f'\nTime: {time.time()-t0:.1f}s', flush=True)
