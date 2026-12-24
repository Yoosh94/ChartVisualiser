"""
Exhaustive grid v4 — vectorized: pre-compute hit times per breakout, O(1) exit evaluation.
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

# ─── GRID ────────────────────────────────────────────────────────────
range_starts = list(range(360, 915, 60))  # every 60 min
range_durs   = [15, 30, 45, 60, 90, 120]
n_ranges = len(range_starts) * len(range_durs)

# Target/stop levels to pre-compute
levels = [0.3, 0.5, 1.0, 1.5, 2.0, 3.0]

# Exit configs: (name, target_level_idx or None, stop_level_idx or None, trail_pct or None)
# level_idx refers to position in `levels` list
target_map = {'p0.3': 0, 'p0.5': 1, 'p1.0': 2, 'p1.5': 3, 'p2.0': 4, 'p3.0': 5}
stop_map = {'s0.3': 0, 's0.5': 1, 's1.0': 2, 's1.5': 3, 's2.0': 4, 's3.0': 5}

exit_configs = [  # (name, target_idx, stop_idx, trail_pct, is_close_only)
    ('p1.0_s0.5', target_map['p1.0'], stop_map['s0.5'], None, False),
    ('p1.5_s0.5', target_map['p1.5'], stop_map['s0.5'], None, False),
    ('p2.0_s0.5', target_map['p2.0'], stop_map['s0.5'], None, False),
    ('p3.0_s0.5', target_map['p3.0'], stop_map['s0.5'], None, False),
    ('p1.0_s1.0', target_map['p1.0'], stop_map['s1.0'], None, False),
    ('p1.5_s1.0', target_map['p1.5'], stop_map['s1.0'], None, False),
    ('p2.0_s1.0', target_map['p2.0'], stop_map['s1.0'], None, False),
    ('p3.0_s1.0', target_map['p3.0'], stop_map['s1.0'], None, False),
    ('p2.0_s3.0', target_map['p2.0'], stop_map['s3.0'], None, False),
    ('close_s1.0', None, stop_map['s1.0'], None, True),
    ('close_s3.0', None, stop_map['s3.0'], None, True),
]

# Trailing stops need special handling (loop per breakout)
trail_configs = [
    ('t1.0_s0.5', 0.5, 1.0),
    ('t2.0_s1.0', 1.0, 2.0),
    ('t2.0_s3.0', 3.0, 2.0),
]

# ─── PHASE 1: Find breakouts + pre-compute hit times ────────────────
print('Phase 1: breakouts + hit times...', flush=True)

from collections import defaultdict
breakout_groups = defaultdict(list)  # (rs, rd, dir) -> [(sd, start_i, ep, hit_t, hit_s, close_pnl), ...]
# hit_t[i] = index of first candle hitting level[i] target (or high sentinel)
# hit_s[i] = index of first candle hitting level[i] stop (or high sentinel)
# close_pnl = final PnL if held to end

HIT_NONE = 10**9  # sentinel: not hit

for rs in range_starts:
    for rd in range_durs:
        re = rs + rd
        for sd in all_sds:
            sd_data = session_np[sd]
            jst = sd_data['jst']; opn = sd_data['open']
            high = sd_data['high']; low = sd_data['low']
            close = sd_data['close']; n = len(high)
            
            mask = (jst >= rs) & (jst < re)
            idxs = np.where(mask)[0]
            if len(idxs) < 3: continue
            rh = float(high[idxs].max())
            rl = float(low[idxs].min())
            if rh == rl: continue
            
            post = np.where(jst >= re)[0]
            if len(post) == 0 or post[0] >= n - 2: continue
            ps = int(post[0])
            
            for direction, brk_arr, range_ref in [
                (1, np.where(high > rh)[0], rh),
                (-1, np.where(low < rl)[0], rl),
            ]:
                brk = brk_arr[brk_arr >= ps]
                if len(brk) == 0 or brk[0] >= n - 2: continue
                ei = int(brk[0])
                ep = (float(close[ei]) + float(opn[ei])) / 2
                start = ei + 1
                if start >= n - 1: continue
                
                # Pre-compute hit times for all levels
                n_rem = n - start
                clos = close[start:]; hgh = high[start:]; lw = low[start:]
                last_close = clos[-1]
                
                hit_t = np.full(len(levels), HIT_NONE, dtype=np.int32)
                hit_s = np.full(len(levels), HIT_NONE, dtype=np.int32)
                
                if direction == 1:  # long
                    for li, lvl in enumerate(levels):
                        tp = ep * (1 + lvl / 100)
                        ti = np.where(hgh >= tp)[0]
                        if len(ti) > 0: hit_t[li] = int(ti[0])
                        sl = ep * (1 - lvl / 100)
                        si = np.where(lw <= sl)[0]
                        if len(si) > 0: hit_s[li] = int(si[0])
                    close_pnl = (last_close - ep) / ep * 100
                else:  # short
                    for li, lvl in enumerate(levels):
                        tp = ep * (1 - lvl / 100)
                        ti = np.where(lw <= tp)[0]
                        if len(ti) > 0: hit_t[li] = int(ti[0])
                        sl = ep * (1 + lvl / 100)
                        si = np.where(hgh >= sl)[0]
                        if len(si) > 0: hit_s[li] = int(si[0])
                    close_pnl = (ep - last_close) / ep * 100
                
                breakout_groups[(rs, rd, direction)].append(
                    (sd, start, ep, hit_t, hit_s, close_pnl, n_rem, hgh, lw)
                )

print(f'  {len(breakout_groups)} groups', flush=True)

# ─── PHASE 2: Evaluate exits ───────────────────────────────────────
print('Phase 2: evaluating exits (O(1) per exit)...', flush=True)
results = []

for (rs, rd, direction), bkts in breakout_groups.items():
    ct = len(bkts)
    if ct < 100: continue
    label = f'{rs//60:02d}:{rs%60:02d}-{(rs+rd)//60:02d}:{(rs+rd)%60:02d}h'
    
    # 2a: Fixed target+stop exits (O(1) per exit)
    for ename, t_idx, s_idx, _, _ in exit_configs:
        total_r = 0.0; wins = 0
        for sd, start, ep, hit_t, hit_s, close_pnl, n_rem, hgh, lw in bkts:
            # Determine which hits first: target or stop or none
            ti = hit_t[t_idx] if t_idx is not None else HIT_NONE
            si = hit_s[s_idx] if s_idx is not None else HIT_NONE
            
            stop_pct = levels[s_idx] if s_idx is not None else 0
            if stop_pct == 0: continue
            
            if ti < si:
                r = levels[t_idx] / stop_pct  # profit / stop
            elif si < HIT_NONE:
                r = -1.0  # stop hit = -1R
            else:
                r = close_pnl / stop_pct
            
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
    
    # 2b: Trailing exits (need per-breakout loop)
    for ename, stop_pct, trail_pct in trail_configs:
        total_r = 0.0; wins = 0
        for sd, start, ep, hit_t, hit_s, close_pnl, n_rem, hgh, lw in bkts:
            r = None
            if direction == 1:  # long
                best = ep; floor = ep * (1 - stop_pct / 100)
                sl = max(ep * (1 - trail_pct / 100), floor)
                exit_i = n_rem - 1
                for i in range(min(n_rem, 2000)):
                    if hgh[i] > best: best = hgh[i]
                    sl = max(best * (1 - trail_pct / 100), floor)
                    if lw[i] <= sl: exit_i = i; break
                xp = hgh[-1] if exit_i >= n_rem - 1 else lw[exit_i]
                pnl = (xp - ep) / ep * 100
            else:  # short
                best = ep; ceil = ep * (1 + stop_pct / 100)
                sl = min(ep * (1 + trail_pct / 100), ceil)
                exit_i = n_rem - 1
                for i in range(min(n_rem, 2000)):
                    if lw[i] < best: best = lw[i]
                    sl = min(best * (1 + trail_pct / 100), ceil)
                    if hgh[i] >= sl: exit_i = i; break
                xp = lw[-1] if exit_i >= n_rem - 1 else hgh[exit_i]
                pnl = (ep - xp) / ep * 100
            
            r = pnl / stop_pct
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
for title, sort_by, min_trades, top_n in [
    ('TOP 30 — TOTAL R', 'total_r', 0, 30),
    ('TOP 15 — WIN RATE (>250 TRADES)', 'wr', 250, 15),
    ('TOP 15 — AVG R (>150 TRADES)', 'avg_r', 150, 15),
    ('TOP 15 — WR × AVG R (>200 TRADES)', 'score', 200, 15),
]:
    sub = dfr[dfr['trades'] >= min_trades].copy() if min_trades > 0 else dfr.copy()
    sub['score'] = sub['wr'] * sub['avg_r']
    sub = sub.sort_values(sort_by, ascending=False).head(top_n)
    
    dirlab = {1: 'Long', -1: 'Sht '}
    print(f'\n{"="*110}')
    print(f'{title}')
    print(f'{"="*110}')
    for i, (_, r) in enumerate(sub.iterrows()):
        print(f'{i+1:>3d} {r["range"]:>14s} {dirlab.get(r["dir"],"?"):>4s} {r["exit"]:>12s} '
              f'T={r["trades"]:>5d} WR={r["wr"]:>5.1f}% avg={r["avg_r"]:>+7.3f}R tot={r["total_r"]:>+8.1f}R')

# Best per exit
print(f'\n{"="*100}')
print(f'BEST PER EXIT (by total R)')
print(f'{"="*100}')
dirlab = {1: 'Long', -1: 'Sht '}
for en in [e[0] for e in exit_configs] + [e[0] for e in trail_configs]:
    sub = dfr[dfr['exit'] == en].sort_values('total_r', ascending=False)
    if len(sub) == 0: continue
    b = sub.iloc[0]
    print(f'{en:>12s}: {b["range"]:>14s} {dirlab.get(b["dir"],"?"):>4s} '
          f'T={b["trades"]:>5d} WR={b["wr"]:>5.1f}% avg={b["avg_r"]:>+7.3f}R tot={b["total_r"]:>+8.1f}R')

# Best per direction
print(f'\n{"="*80}')
print(f'BEST PER DIRECTION')
print(f'{"="*80}')
for dlabel, dval in [('Long Only', 1), ('Short Only', -1)]:
    sub = dfr[dfr['dir'] == dval].sort_values('total_r', ascending=False)
    b = sub.iloc[0]
    print(f'{dlabel:>10s}: {b["range"]:>14s} {b["exit"]:>12s} '
          f'T={b["trades"]:>5d} WR={b["wr"]:>5.1f}% avg={b["avg_r"]:>+7.3f}R tot={b["total_r"]:>+8.1f}R')

dfr.to_csv(OUT / 'exhaustive_grid_results.csv', index=False)
print(f'\nDone. {time.time()-t0:.0f}s')
