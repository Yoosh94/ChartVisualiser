"""
Exhaustive grid: every 15-min range start × duration, every exit, long+short.
High RR focus: small stops (0.3%-1%) with 2:1 to 6:1 R:R.
Entry: immediate after breakout (no EMA filter assumption).
"""
import numpy as np, time, sys, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')
sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
t0 = time.time()

print('Loading...', flush=True)
import pandas as pd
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
data['jst_min'] = data['jst'].dt.hour * 60 + data['jst'].dt.minute
data['jst_hour'] = data['jst'].dt.hour
data['jst_date'] = data['jst'].dt.date
data['session_date'] = data['jst_date'].astype(object)
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)
data['jst_min_fe'] = data['jst_min'].astype(float)
for sd, grp in data.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    if roll.any(): data.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440

# Build per-session numpy arrays
print('Building arrays...', flush=True)
session_np = {}
for sd, grp in data.groupby('session_date'):
    sc = grp.sort_values('jst_min_fe')
    session_np[sd] = {
        'jst_min': sc['jst_min'].values.astype(np.float64),
        'jst_fe': sc['jst_min_fe'].values.astype(np.float64),
        'open': sc['open'].values.astype(np.float64),
        'high': sc['high'].values.astype(np.float64),
        'low': sc['low'].values.astype(np.float64),
        'close': sc['close'].values.astype(np.float64),
    }
all_sds = sorted(session_np.keys())
print(f'  {len(all_sds)} sessions', flush=True)

# ─── RANGE CONFIGS: every 15 min × durations ─────────────────────────
# Range start: 00:00 to 15:00 (every 15 min = 61 starts)
# Duration: 15, 30, 45, 60, 75, 90, 105, 120, 150, 180 min
range_starts_15 = list(range(0, 915, 15))  # 00:00 to 15:15
range_durs_list = [15, 30, 45, 60, 75, 90, 105, 120, 150, 180]

# ─── EXIT CONFIGS — HIGH RR FOCUS ────────────────────────────────────
# (name, profit%, stop%, trail%)
# High RR: small stop, realistic target
exits = [
    ('p1.0_s0.5', 1.0, 0.5, None),   # 2:1
    ('p1.5_s0.5', 1.5, 0.5, None),   # 3:1
    ('p2.0_s0.5', 2.0, 0.5, None),   # 4:1
    ('p1.0_s1.0', 1.0, 1.0, None),   # 1:1
    ('p1.5_s1.0', 1.5, 1.0, None),   # 1.5:1
    ('p2.0_s1.0', 2.0, 1.0, None),   # 2:1
    ('p3.0_s1.0', 3.0, 1.0, None),   # 3:1
    ('p2.0_s2.0', 2.0, 2.0, None),   # 1:1
    ('p2.0_s3.0', 2.0, 3.0, None),   # 0.67:1
    ('t1.0_s1.0', None, 1.0, 1.0),   # trail 1%
    ('t2.0_s1.0', None, 1.0, 2.0),   # trail 2%
    ('t2.0_s3.0', None, 3.0, 2.0),   # trail 2% wide stop
    ('rr2_s1.0', None, 1.0, None),   # 2R target (= 2% on 1% stop)
    # Pure session close + stop
    ('close_s1.0', None, 1.0, None),
    ('close_s3.0', None, 3.0, None),
]

# Direction: -1=short, 0=both, 1=long
directions = [0, 1, -1]

# ─── SIMULATE TRADE ──────────────────────────────────────────────────
def sim_trade(dir_val, ep, n, closes, highs, lows, jst_fe, profit_pct, stop_pct, trail_pct, is_rr2=False):
    """Simulate a trade. Returns PnL in R (1R = stop distance)."""
    exit_idx = n - 1; reason = 'close'
    
    if dir_val == 1:  # long
        stop = ep * (1 - stop_pct / 100) if stop_pct else -np.inf
        
        if profit_pct:
            # Fixed profit target
            tp = ep * (1 + profit_pct / 100)
            hi = np.where(highs[:exit_idx+1] >= tp)[0]
            if len(hi) > 0 and hi[0] < exit_idx:
                exit_idx = hi[0]; reason = 'target'
        elif trail_pct:
            # Trailing stop
            best = ep
            floor = ep * (1 - stop_pct / 100) if stop_pct else -np.inf
            sl_t = max(ep * (1 - trail_pct / 100), floor)
            for i in range(min(exit_idx + 1, n)):
                if highs[i] > best: best = highs[i]
                sl_t = max(best * (1 - trail_pct / 100), floor)
                if lows[i] <= sl_t: exit_idx = i; reason = 'trail'; break
        elif is_rr2:
            tp = ep + 2 * (ep - stop)
            hi = np.where(highs[:exit_idx+1] >= tp)[0]
            if len(hi) > 0 and hi[0] < exit_idx:
                exit_idx = hi[0]; reason = 'target'
        
        if stop_pct:
            si = np.where(lows[:exit_idx+1] <= stop)[0]
            if len(si) > 0 and si[0] < exit_idx:
                exit_idx = si[0]; reason = 'stop'
        
        if reason == 'stop': xp = stop
        elif reason == 'target': xp = ep * (1 + profit_pct / 100) if profit_pct else tp
        else: xp = closes[min(exit_idx, n-1)]
        
        pnl_pct = (xp - ep) / ep * 100  
    else:  # short
        stop = ep * (1 + stop_pct / 100) if stop_pct else np.inf
        
        if profit_pct:
            tp = ep * (1 - profit_pct / 100)
            lo = np.where(lows[:exit_idx+1] <= tp)[0]
            if len(lo) > 0 and lo[0] < exit_idx:
                exit_idx = lo[0]; reason = 'target'
        elif trail_pct:
            best = ep
            ceil = ep * (1 + stop_pct / 100) if stop_pct else np.inf
            sl_t = min(ep * (1 + trail_pct / 100), ceil)
            for i in range(min(exit_idx + 1, n)):
                if lows[i] < best: best = lows[i]
                sl_t = min(best * (1 + trail_pct / 100), ceil)
                if highs[i] >= sl_t: exit_idx = i; reason = 'trail'; break
        elif is_rr2:
            tp = ep - 2 * (stop - ep)
            lo = np.where(lows[:exit_idx+1] <= tp)[0]
            if len(lo) > 0 and lo[0] < exit_idx:
                exit_idx = lo[0]; reason = 'target'
        
        if stop_pct:
            si = np.where(highs[:exit_idx+1] >= stop)[0]
            if len(si) > 0 and si[0] < exit_idx:
                exit_idx = si[0]; reason = 'stop'
        
        if reason == 'stop': xp = stop
        elif reason == 'target': xp = ep * (1 - profit_pct / 100) if profit_pct else tp
        else: xp = closes[min(exit_idx, n-1)]
        
        pnl_pct = (ep - xp) / ep * 100
    
    # Convert to R (1R = stop_pct % of entry)
    r = pnl_pct / stop_pct if stop_pct else pnl_pct * 100
    return r, reason

# ─── GRID SEARCH ─────────────────────────────────────────────────────
results = []
n_ranges = len(range_starts_15) * len(range_durs_list)
n_exits = len(exits)
n_dirs = len(directions)
total_combos = n_ranges * n_exits * n_dirs
combo = 0

print(f'Grid: {n_ranges} range configs × {n_exits} exits × {n_dirs} dirs = {total_combos} combos', flush=True)
print(f'Starting exhaustive search...', flush=True)

for rs in range_starts_15:
    for rd in range_durs_list:
        re = rs + rd
        label = f'{rs//60:02d}:{rs%60:02d}-{re//60:02d}:{re%60:02d}h'

        # Pre-compute breakout data for all sessions for this range
        long_entries = {}  # sd -> (entry_idx, ep)
        short_entries = {}
        
        for sd in all_sds:
            sd_data = session_np[sd]
            jst = sd_data['jst_min']
            open_a = sd_data['open']; high_a = sd_data['high']
            low_a = sd_data['low']; close_a = sd_data['close']
            jst_fe_a = sd_data['jst_fe']; n = len(close_a)
            
            # Range mask
            mask = (jst >= rs) & (jst < re)
            idxs = np.where(mask)[0]
            if len(idxs) < 3: continue
            rh = high_a[idxs].max()
            rl = low_a[idxs].min()
            
            if rh == rl: continue  # no range
            
            # Post-range: check for breakout
            post_mask = jst_fe_a >= re
            post_idxs = np.where(post_mask)[0]
            if len(post_idxs) < 2: continue
            
            # Long: break above range high
            long_brk = np.where(high_a > rh)[0]
            long_brk = long_brk[long_brk >= post_idxs[0]]
            if len(long_brk) > 0 and long_brk[0] < n - 1:
                # Enter at next candle after breakout
                entry_i = long_brk[0]
                ep = (open_a[entry_i] + close_a[entry_i]) / 2
                long_entries[sd] = (entry_i + 1, ep)
            
            # Short: break below range low
            short_brk = np.where(low_a < rl)[0]
            short_brk = short_brk[short_brk >= post_idxs[0]]
            if len(short_brk) > 0 and short_brk[0] < n - 1:
                entry_i = short_brk[0]
                ep = (open_a[entry_i] + close_a[entry_i]) / 2
                short_entries[sd] = (entry_i + 1, ep)
        
        for dir_val in directions:
            for ename, pp, sp, tl in exits:
                combo += 1
                if combo % 5000 == 0:
                    print(f'  {combo}/{total_combos} ({100*combo/total_combos:.0f}%)...', flush=True)
                
                is_rr2 = (ename == 'rr2_s1.0')
                total_r = 0.0; wins = 0; ct = 0; lct = 0; sct = 0
                
                for sd in all_sds:
                    le = sd in long_entries
                    se = sd in short_entries
                    
                    if dir_val == 0:
                        # Both directions, take both (multiple trades/day allowed)
                        take_long = le
                        take_short = se
                    elif dir_val == 1:
                        take_long = le
                        take_short = False
                    else:
                        take_long = False
                        take_short = se
                    
                    sd_data = session_np[sd]
                    close_a = sd_data['close']; high_a = sd_data['high']
                    low_a = sd_data['low']; jst_fe_a = sd_data['jst_fe']
                    n_tot = len(close_a)
                    
                    if take_long:
                        ei, ep = long_entries[sd]
                        if ei < n_tot - 1:
                            r, _ = sim_trade(1, ep, n_tot - ei,
                                close_a[ei:], high_a[ei:], low_a[ei:], jst_fe_a[ei:],
                                pp, sp, tl, is_rr2)
                            total_r += r; ct += 1; lct += 1
                            if r > 0: wins += 1
                    
                    if take_short:
                        ei, ep = short_entries[sd]
                        if ei < n_tot - 1:
                            r, _ = sim_trade(-1, ep, n_tot - ei,
                                close_a[ei:], high_a[ei:], low_a[ei:], jst_fe_a[ei:],
                                pp, sp, tl, is_rr2)
                            total_r += r; ct += 1; sct += 1
                            if r > 0: wins += 1
                
                if ct > 200:
                    results.append({
                        'range': label, 'rs': rs, 'rd': rd,
                        'dir': dir_val, 'exit': ename,
                        'trades': ct, 'long': lct, 'short': sct,
                        'wr': round(wins/ct*100, 1),
                        'avg_r': round(total_r/ct, 3),
                        'total_r': round(total_r, 1),
                    })

dfr = pd.DataFrame(results)
print(f'\n{len(dfr)} valid results from {combo} combos', flush=True)

# ─── REPORT ──────────────────────────────────────────────────────────
# Top 30 by total R
print(f'\n{"="*130}')
print(f'TOP 30 — TOTAL R (ALL CONFIGS)')
print(f'{"="*130}')
top30 = dfr.sort_values('total_r', ascending=False).head(30)
for i, (_, r) in enumerate(top30.iterrows()):
    d = 'Both' if r['dir'] == 0 else ('Long' if r['dir'] == 1 else 'Sht ')
    print(f'{i+1:>3d} {r["range"]:>14s} {d:>4s} {r["exit"]:>12s} '
          f'T={r["trades"]:>5d} L={r["long"]:>4d} S={r["short"]:>4d} '
          f'WR={r["wr"]:>5.1f}% avg={r["avg_r"]:>+7.3f}R tot={r["total_r"]:>+8.1f}R')

# Top by WR (>400 trades)
print(f'\n{"="*130}')
print(f'TOP 15 — WIN RATE (>400 TRADES)')
print(f'{"="*130}')
top_wr = dfr[dfr['trades']>400].sort_values('wr', ascending=False).head(15)
for i, (_, r) in enumerate(top_wr.iterrows()):
    d = 'Both' if r['dir'] == 0 else ('Long' if r['dir'] == 1 else 'Sht ')
    print(f'{i+1:>3d} {r["range"]:>14s} {d:>4s} {r["exit"]:>12s} '
          f'T={r["trades"]:>5d} L={r["long"]:>4d} S={r["short"]:>4d} '
          f'WR={r["wr"]:>5.1f}% avg={r["avg_r"]:>+7.3f}R tot={r["total_r"]:>+8.1f}R')

# Top by avg_R (high RR, >200 trades)
print(f'\n{"="*130}')
print(f'TOP 15 — AVG R (>200 TRADES)')
print(f'{"="*130}')
top_avg = dfr[dfr['trades']>200].sort_values('avg_r', ascending=False).head(15)
for i, (_, r) in enumerate(top_avg.iterrows()):
    d = 'Both' if r['dir'] == 0 else ('Long' if r['dir'] == 1 else 'Sht ')
    print(f'{i+1:>3d} {r["range"]:>14s} {d:>4s} {r["exit"]:>12s} '
          f'T={r["trades"]:>5d} L={r["long"]:>4d} S={r["short"]:>4d} '
          f'WR={r["wr"]:>5.1f}% avg={r["avg_r"]:>+7.3f}R tot={r["total_r"]:>+8.1f}R')

# Top by WR*avg_R (quality score, >200 trades)
print(f'\n{"="*130}')
print(f'TOP 15 — WR × AVG R (quality, >200 trades)')
print(f'{"="*130}')
dfr['score'] = dfr['wr'] * dfr['avg_r'] * dfr['trades'].apply(lambda x: min(1, x/1000))
top_score = dfr[dfr['trades']>200].sort_values('score', ascending=False).head(15)
for i, (_, r) in enumerate(top_score.iterrows()):
    d = 'Both' if r['dir'] == 0 else ('Long' if r['dir'] == 1 else 'Sht ')
    print(f'{i+1:>3d} {r["range"]:>14s} {d:>4s} {r["exit"]:>12s} '
          f'T={r["trades"]:>5d} L={r["long"]:>4d} S={r["short"]:>4d} '
          f'WR={r["wr"]:>5.1f}% avg={r["avg_r"]:>+7.3f}R tot={r["total_r"]:>+8.1f}R')

# Best per exit type
print(f'\n{"="*100}')
print(f'BEST PER EXIT TYPE')
print(f'{"="*100}')
for en in [e[0] for e in exits]:
    sub = dfr[dfr['exit'] == en].sort_values('total_r', ascending=False)
    if len(sub) > 0:
        b = sub.iloc[0]
        d = 'Both' if b['dir'] == 0 else ('Long' if b['dir'] == 1 else 'Sht ')
        print(f'{en:>12s}: {b["range"]:>14s} {d:>4s} '
              f'T={b["trades"]:>5d} WR={b["wr"]:>5.1f}% avg={b["avg_r"]:>+7.3f}R tot={b["total_r"]:>+8.1f}R')

dfr.to_csv(OUT / 'exhaustive_grid_results.csv', index=False)
print(f'\nSaved. Elapsed: {time.time()-t0:.0f}s')
