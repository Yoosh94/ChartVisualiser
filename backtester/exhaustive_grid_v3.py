"""
Exhaustive grid v3 — fast: pre-compute price paths, O(1) per exit.
Range starts: every 30 min. Durations: 15-180 min.
"""
import numpy as np, time, sys, warnings, pandas as pd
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
        'open': sc['open'].values.astype(np.float64),
        'high': sc['high'].values.astype(np.float64),
        'low': sc['low'].values.astype(np.float64),
        'close': sc['close'].values.astype(np.float64),
    }
all_sds = sorted(session_np.keys())
print(f'{len(all_sds)} sessions', flush=True)

# ─── GRID (reduced resolution) ──────────────────────────────────────
range_starts = list(range(360, 915, 30))  # every 30 min: 06:00-15:00
range_durs  = [15, 30, 45, 60, 75, 90, 105, 120, 150, 180]

exits = [  # (name, profit%, stop%, trail%)
    ('p1.0_s0.5', 1.0, 0.5, None),
    ('p1.5_s0.5', 1.5, 0.5, None),
    ('p2.0_s0.5', 2.0, 0.5, None),
    ('p3.0_s0.5', 3.0, 0.5, None),
    ('p1.0_s1.0', 1.0, 1.0, None),
    ('p2.0_s1.0', 2.0, 1.0, None),
    ('p3.0_s1.0', 3.0, 1.0, None),
    ('p2.0_s3.0', 2.0, 3.0, None),
    ('t1.0_s0.5', None, 0.5, 1.0),
    ('t2.0_s1.0', None, 1.0, 2.0),
    ('t2.0_s3.0', None, 3.0, 2.0),
    ('close_s1.0', None, 1.0, None),
    ('close_s3.0', None, 3.0, None),
]

# ─── PHASE 1: Find breakouts ────────────────────────────────────────
from collections import defaultdict
print('Phase 1: breakouts...', flush=True)

by_range_dir = defaultdict(list)  # (rs, rd, dir) -> [(sd, start_i, ep), ...]

for rs in range_starts:
    for rd in range_durs:
        re = rs + rd
        for sd in all_sds:
            sd_data = session_np[sd]
            jst = sd_data['jst']; high = sd_data['high']; low = sd_data['low']
            n = len(high)
            
            mask = (jst >= rs) & (jst < re)
            idxs = np.where(mask)[0]
            if len(idxs) < 3: continue
            rh = float(high[idxs].max())
            rl = float(low[idxs].min())
            if rh == rl: continue
            
            post = np.where(jst >= re)[0]
            if len(post) == 0 or post[0] >= n - 2: continue
            ps = int(post[0])
            
            # Long
            lb = np.where(high > rh)[0]
            lb = lb[lb >= ps]
            if len(lb) > 0 and lb[0] < n - 2:
                ei = int(lb[0])
                ep = (float(sd_data['close'][ei]) + float(sd_data['open'][ei])) / 2
                by_range_dir[(rs, rd, 1)].append((sd, ei + 1, ep))
            
            # Short
            sb = np.where(low < rl)[0]
            sb = sb[sb >= ps]
            if len(sb) > 0 and sb[0] < n - 2:
                ei = int(sb[0])
                ep = (float(sd_data['close'][ei]) + float(sd_data['open'][ei])) / 2
                by_range_dir[(rs, rd, -1)].append((sd, ei + 1, ep))

print(f'  {len(by_range_dir)} range×dir groups', flush=True)

# ─── PHASE 2: Pre-compute PnL per exit per breakout group ───────────
print('Phase 2: evaluating...', flush=True)
results = []
total_eval = len(by_range_dir) * len(exits)
ev = 0

for (rs, rd, direction), bkts in by_range_dir.items():
    # Pre-compute price paths for all breakouts in this group
    # For each breakout, we need to find when each % level is hit
    # We can do this by computing: for each % level, the candle index where it's hit
    
    # PnL per breakout under each exit type
    # pnl[exit_idx][b_idx] = PnL in R
    ct = len(bkts)
    if ct < 100: continue  # skip too-small groups
    
    label = f'{rs//60:02d}:{rs%60:02d}-{(rs+rd)//60:02d}:{(rs+rd)%60:02d}h'
    
    # For each exit type, compute PnL for all breakouts
    for ename, pp, sp, tl in exits:
        ev += 1
        if ev % 200 == 0:
            print(f'  {ev}/{total_eval} ({100*ev/total_eval:.0f}%)...', flush=True)
        
        total_r = 0.0; wins = 0
        
        for sd, start_i, ep in bkts:
            sd_data = session_np[sd]
            n_tot = len(sd_data['close'])
            if start_i >= n_tot - 1: continue
            
            closes = sd_data['close'][start_i:]
            highs = sd_data['high'][start_i:]
            lows = sd_data['low'][start_i:]
            n = len(closes); exit_i = n - 1; reason = 'close'
            
            # Apply stop first (helps set bounds for trail)
            if sp:
                if direction == 1:
                    sl = ep * (1 - sp / 100)
                    si = np.where(lows <= sl)[0]
                else:
                    sl = ep * (1 + sp / 100)
                    si = np.where(highs >= sl)[0]
                if len(si) > 0 and si[0] < exit_i:
                    exit_i = si[0]; reason = 'stop'
            
            # Apply profit target or trail
            if pp:  # fixed target
                if direction == 1:
                    tp = ep * (1 + pp / 100)
                    hi = np.where(highs[:exit_i+1] >= tp)[0]
                else:
                    tp = ep * (1 - pp / 100)
                    hi = np.where(lows[:exit_i+1] <= tp)[0]
                if len(hi) > 0 and hi[0] < exit_i:
                    exit_i = hi[0]; reason = 'target'
            elif tl:  # trailing stop
                if direction == 1:
                    best = ep
                    floor = ep * (1 - sp / 100) if sp else -np.inf
                    sl_t = max(ep * (1 - tl / 100), floor)
                    for i in range(min(exit_i + 1, n)):
                        if highs[i] > best: best = highs[i]
                        sl_t = max(best * (1 - tl / 100), floor)
                        if lows[i] <= sl_t: exit_i = i; reason = 'trail'; break
                else:
                    best = ep
                    ceil = ep * (1 + sp / 100) if sp else np.inf
                    sl_t = min(ep * (1 + tl / 100), ceil)
                    for i in range(min(exit_i + 1, n)):
                        if lows[i] < best: best = lows[i]
                        sl_t = min(best * (1 + tl / 100), ceil)
                        if highs[i] >= sl_t: exit_i = i; reason = 'trail'; break
            
            # Compute PnL
            if reason == 'stop': xp = sl
            elif reason == 'target': xp = tp
            else: xp = closes[min(exit_i, n-1)]
            
            if direction == 1:
                pnl = (xp - ep) / ep * 100
            else:
                pnl = (ep - xp) / ep * 100
            
            r = pnl / sp if sp else pnl
            total_r += r
            if r > 0: wins += 1
        
        results.append({
            'range': label, 'rs': rs, 'rd': rd,
            'dir': direction, 'exit': ename,
            'trades': ct,
            'wr': round(wins/ct*100, 1),
            'avg_r': round(total_r/ct, 3),
            'total_r': round(total_r, 1),
        })

dfr = pd.DataFrame(results)
print(f'\n{len(dfr)} results', flush=True)

# ─── REPORT ──────────────────────────────────────────────────────────
for title, sort_by, wr_filter, top_n in [
    ('TOP 30 — TOTAL R', 'total_r', 0, 30),
    ('TOP 15 — WIN RATE (>300 TRADES)', 'wr', 300, 15),
    ('TOP 15 — AVG R (>200 TRADES)', 'avg_r', 200, 15),
]:
    sub = dfr[dfr['trades'] >= wr_filter] if wr_filter > 0 else dfr
    sub = sub.sort_values(sort_by, ascending=False).head(top_n)
    
    print(f'\n{"="*120}')
    print(f'{title}')
    print(f'{"="*120}')
    dirlab = {1: 'Long', -1: 'Sht', 0: 'Both'}
    for i, (_, r) in enumerate(sub.iterrows()):
        print(f'{i+1:>3d} {r["range"]:>14s} {dirlab.get(r["dir"], "?"):>4s} {r["exit"]:>12s} '
              f'T={r["trades"]:>5d} WR={r["wr"]:>5.1f}% avg={r["avg_r"]:>+7.3f}R tot={r["total_r"]:>+8.1f}R')

# Best per exit
print(f'\n{"="*100}')
print(f'BEST PER EXIT (by total R)')
print(f'{"="*100}')
dirlab = {1: 'Long', -1: 'Sht', 0: 'Both'}
for en in [e[0] for e in exits]:
    sub = dfr[dfr['exit'] == en].sort_values('total_r', ascending=False)
    b = sub.iloc[0]
    print(f'{en:>12s}: {b["range"]:>14s} {dirlab.get(b["dir"],"?"):>4s} '
          f'T={b["trades"]:>5d} WR={b["wr"]:>5.1f}% avg={b["avg_r"]:>+7.3f}R tot={b["total_r"]:>+8.1f}R')

# Best per direction
print(f'\n{"="*80}')
print(f'BEST PER DIRECTION')
print(f'{"="*80}')
for dlabel, dval in [('Long', 1), ('Short', -1)]:
    sub = dfr[dfr['dir'] == dval].sort_values('total_r', ascending=False)
    b = sub.iloc[0]
    print(f'{dlabel:>6s}: {b["range"]:>14s} {b["exit"]:>12s} '
          f'T={b["trades"]:>5d} WR={b["wr"]:>5.1f}% avg={b["avg_r"]:>+7.3f}R tot={b["total_r"]:>+8.1f}R')

dfr.to_csv(OUT / 'exhaustive_grid_results.csv', index=False)
print(f'\nDone. {time.time()-t0:.0f}s')
