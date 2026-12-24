"""
Exhaustive grid — FAST: iterate sessions once, cache all breakouts, batch exits.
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

# Session arrays
session_np = {}
for sd, grp in data.groupby('session_date'):
    sc = grp.sort_values('jst_min_fe')
    session_np[sd] = {
        'jst': sc['jst_min'].values.astype(np.float64),
        'jst_fe': sc['jst_min_fe'].values.astype(np.float64),
        'open': sc['open'].values.astype(np.float64),
        'high': sc['high'].values.astype(np.float64),
        'low': sc['low'].values.astype(np.float64),
        'close': sc['close'].values.astype(np.float64),
        'year': int(str(sd)[:4]),
    }
all_sds = sorted(session_np.keys())
print(f'{len(all_sds)} sessions', flush=True)

# ─── GRID PARAMS ─────────────────────────────────────────────────────
# Range starts: 06:00 to 15:00, every 15 min
range_starts = list(range(360, 915, 15))  # 06:00=360 to 15:00=900
range_durs = [15, 30, 45, 60, 75, 90, 105, 120, 150, 180]

# Exits: (short_name, profit%, stop%, trail%, is_rr2)
exits = [
    ('p1.0_s0.5', 1.0, 0.5, None, False),   # 2:1
    ('p1.5_s0.5', 1.5, 0.5, None, False),   # 3:1
    ('p2.0_s0.5', 2.0, 0.5, None, False),   # 4:1
    ('p3.0_s0.5', 3.0, 0.5, None, False),   # 6:1
    ('p1.0_s1.0', 1.0, 1.0, None, False),   # 1:1
    ('p1.5_s1.0', 1.5, 1.0, None, False),   # 1.5:1
    ('p2.0_s1.0', 2.0, 1.0, None, False),   # 2:1
    ('p3.0_s1.0', 3.0, 1.0, None, False),   # 3:1
    ('p2.0_s3.0', 2.0, 3.0, None, False),   # 0.67:1
    ('t1.0_s0.5', None, 0.5, 1.0, False),   # trail 1% tight stop
    ('t2.0_s1.0', None, 1.0, 2.0, False),   # trail 2%
    ('t2.0_s3.0', None, 3.0, 2.0, False),   # trail 2% wide stop
    ('close_s1.0', None, 1.0, None, False),  # session close + 1% stop
    ('close_s3.0', None, 3.0, None, False),  # session close + 3% stop
]

# ─── PHASE 1: Find all breakouts for all range configs ──────────────
print('Phase 1: finding all breakouts...', flush=True)
# Storage: list of (sd, range_idx, entry_idx, ep, direction)
# direction: 1=long, -1=short
n_ranges = len(range_starts) * len(range_durs)
breakouts = []  # list of (sd_id, range_id, entry_idx, ep, dir)

for rs in range_starts:
    for rd in range_durs:
        re = rs + rd
        for sd in all_sds:
            sd_data = session_np[sd]
            jst = sd_data['jst']; high = sd_data['high']; low = sd_data['low']
            n = len(high)
            
            # Range
            mask = (jst >= rs) & (jst < re)
            idxs = np.where(mask)[0]
            if len(idxs) < 3: continue
            rh = float(high[idxs].max())
            rl = float(low[idxs].min())
            if rh == rl: continue
            
            # Post-range index
            post_mask = jst >= re
            post_start = int(np.where(post_mask)[0][0]) if post_mask.any() else n
            if post_start >= n - 2: continue
            
            # Long breakout
            lb = np.where(high > rh)[0]
            lb = lb[lb >= post_start]
            if len(lb) > 0 and lb[0] < n - 2:
                ei = int(lb[0])
                ep = (float(sd_data['open'][ei]) + float(sd_data['close'][ei])) / 2
                breakouts.append((sd, rs, rd, ei + 1, ep, 1))
            
            # Short breakout
            sb = np.where(low < rl)[0]
            sb = sb[sb >= post_start]
            if len(sb) > 0 and sb[0] < n - 2:
                ei = int(sb[0])
                ep = (float(sd_data['open'][ei]) + float(sd_data['close'][ei])) / 2
                breakouts.append((sd, rs, rd, ei + 1, ep, -1))

print(f'  {len(breakouts)} total breakout opportunities', flush=True)

# Convert to structured array for fast access
# Group by (rs, rd) for per-range lookup
from collections import defaultdict
by_range = defaultdict(list)
for b in breakouts:
    by_range[(b[1], b[2])].append(b)
print(f'  Across {len(by_range)} range configs with trades', flush=True)

# ─── PHASE 2: Evaluate exits per range config ───────────────────────
print('Phase 2: evaluating exits...', flush=True)

def sim_r(ep, start_i, sd, dir_val, profit_pct, stop_pct, trail_pct, is_rr2):
    """Returns PnL in R."""
    sd_data = session_np[sd]
    n_tot = len(sd_data['close'])
    if start_i >= n_tot - 1: return None
    
    closes = sd_data['close'][start_i:]
    highs = sd_data['high'][start_i:]
    lows = sd_data['low'][start_i:]
    n = len(closes)
    exit_idx = n - 1; reason = 'close'
    
    if dir_val == 1:  # long
        if stop_pct:
            sl = ep * (1 - stop_pct / 100)
            si = np.where(lows[:exit_idx+1] <= sl)[0]
            if len(si) > 0 and si[0] < exit_idx:
                exit_idx = si[0]; reason = 'stop'
        if profit_pct:
            tp = ep * (1 + profit_pct / 100)
            hi = np.where(highs[:exit_idx+1] >= tp)[0]
            if len(hi) > 0 and hi[0] < exit_idx:
                exit_idx = hi[0]; reason = 'target'
        elif trail_pct:
            best = ep
            floor = ep * (1 - stop_pct / 100) if stop_pct else -np.inf
            sl_t = max(ep * (1 - trail_pct / 100), floor)
            for i in range(min(exit_idx + 1, n)):
                if highs[i] > best: best = highs[i]
                sl_t = max(best * (1 - trail_pct / 100), floor)
                if lows[i] <= sl_t: exit_idx = i; reason = 'trail'; break
        
        if reason == 'stop': xp = sl
        elif reason == 'target': xp = ep * (1 + profit_pct / 100) if profit_pct else ep + 2 * (ep - sl) if stop_pct else closes[exit_idx]
        else: xp = closes[exit_idx]
        pnl_pct = (xp - ep) / ep * 100
    else:  # short
        if stop_pct:
            sl = ep * (1 + stop_pct / 100)
            si = np.where(highs[:exit_idx+1] >= sl)[0]
            if len(si) > 0 and si[0] < exit_idx:
                exit_idx = si[0]; reason = 'stop'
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
        
        if reason == 'stop': xp = sl
        elif reason == 'target': xp = ep * (1 - profit_pct / 100) if profit_pct else ep - 2 * (sl - ep) if stop_pct else closes[exit_idx]
        else: xp = closes[exit_idx]
        pnl_pct = (ep - xp) / ep * 100
    
    return pnl_pct / stop_pct if stop_pct else (pnl_pct / abs(pnl_pct) if pnl_pct != 0 else 0)

results = []
total_eval = len(by_range) * len(exits)
eval_count = 0

for (rs, rd), bkts in by_range.items():
    label = f'{rs//60:02d}:{rs%60:02d}-{(rs+rd)//60:02d}:{(rs+rd)%60:02d}h'
    
    # Pre-group by direction
    long_bkts = [b for b in bkts if b[5] == 1]
    short_bkts = [b for b in bkts if b[5] == -1]
    
    # Session-level dedup: for both mode, take only first breakout per session per direction
    # Actually for separate directions, no need to dedup
    # For "both" mode, we take all (both long and short on same day)
    
    for ename, pp, sp, tl, is_rr2 in exits:
        eval_count += 1
        if eval_count % 200 == 0:
            print(f'  {eval_count}/{total_eval}...', flush=True)
        
        for dir_val in [1, -1, 0]:
            if dir_val == 1:
                bkts_iter = long_bkts
                lct, sct = len(bkts_iter), 0
            elif dir_val == -1:
                bkts_iter = short_bkts
                lct, sct = 0, len(bkts_iter)
            else:  # both
                bkts_iter = bkts
                lct, sct = len(long_bkts), len(short_bkts)
            
            if not bkts_iter: continue
            
            total_r = 0.0; wins = 0
            for b in bkts_iter:
                sd, _, _, start_i, ep, d = b
                r = sim_r(ep, start_i, sd, d, pp, sp, tl, is_rr2)
                if r is not None:
                    total_r += r
                    if r > 0: wins += 1
            
            ct = len(bkts_iter)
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
print(f'\n{len(dfr)} valid results', flush=True)

# ─── REPORT ──────────────────────────────────────────────────────────
pd.set_option('display.max_columns', 15)

for title, sort_by, top_n in [
    ('TOP 30 — TOTAL R (ALL)', 'total_r', 30),
    ('TOP 15 — WIN RATE (>400 TRADES)', 'wr', 15),
    ('TOP 15 — AVG R (>200 TRADES)', 'avg_r', 15),
]:
    if sort_by == 'wr':
        sub = dfr[dfr['trades'] > 400]
    elif sort_by == 'avg_r':
        sub = dfr[dfr['trades'] > 200]
    else:
        sub = dfr
    sub = sub.sort_values(sort_by, ascending=False).head(top_n)
    
    print(f'\n{"="*120}')
    print(f'{title}')
    print(f'{"="*120}')
    for i, (_, r) in enumerate(sub.iterrows()):
        d = 'Both' if r['dir'] == 0 else ('Long' if r['dir'] == 1 else 'Sht')
        print(f'{i+1:>3d} {r["range"]:>14s} {d:>4s} {r["exit"]:>12s} '
              f'T={r["trades"]:>5d} L={r["long"]:>4d} S={r["short"]:>4d} '
              f'WR={r["wr"]:>5.1f}% avg={r["avg_r"]:>+7.3f}R tot={r["total_r"]:>+8.1f}R')

# Best per exit type
print(f'\n{"="*100}')
print(f'BEST PER EXIT TYPE (by total R)')
print(f'{"="*100}')
for en in [e[0] for e in exits]:
    sub = dfr[dfr['exit'] == en].sort_values('total_r', ascending=False)
    if len(sub) > 0:
        b = sub.iloc[0]
        d = 'Both' if b['dir'] == 0 else ('Long' if b['dir'] == 1 else 'Sht')
        print(f'{en:>12s}: {b["range"]:>14s} {d:>4s} '
              f'T={b["trades"]:>5d} WR={b["wr"]:>5.1f}% avg={b["avg_r"]:>+7.3f}R tot={b["total_r"]:>+8.1f}R')

# Best per direction
print(f'\n{"="*80}')
print(f'BEST PER DIRECTION')
print(f'{"="*80}')
for dlabel, dval in [('Long', 1), ('Short', -1), ('Both', 0)]:
    sub = dfr[dfr['dir'] == dval].sort_values('total_r', ascending=False)
    if len(sub) > 0:
        b = sub.iloc[0]
        print(f'{dlabel:>6s}: {b["range"]:>14s} {b["exit"]:>12s} '
              f'T={b["trades"]:>5d} L={b["long"]:>4d} S={b["short"]:>4d} '
              f'WR={b["wr"]:>5.1f}% avg={b["avg_r"]:>+7.3f}R tot={b["total_r"]:>+8.1f}R')

dfr.to_csv(OUT / 'exhaustive_grid_results.csv', index=False)
print(f'\nDone. {time.time()-t0:.0f}s')
