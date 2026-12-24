"""
Optimized: pre-compute all trades per session/range/EMA, then evaluate exits.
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

# 15m candles with EMAs
data['15m_key'] = data['jst'].dt.floor('15min')
c15 = data.groupby(['session_date','15m_key']).agg(
    jst=('jst','first'), open=('open','first'),
    high=('high','max'), low=('low','min'),
    close=('close','last'),
).reset_index()
c15['jst_min'] = c15['jst'].dt.hour * 60 + c15['jst'].dt.minute
for sd, grp in c15.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    c15.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440

for ep in [5, 8, 10, 13]:
    c15[f'ema{ep}'] = c15.groupby('session_date')['close'].transform(
        lambda x: x.ewm(span=ep, adjust=False).mean())

print(f'  {len(c15):,} 15m candles', flush=True)

# Build session data as dicts of numpy arrays for speed
session_data = {}
for sd, grp in data.groupby('session_date'):
    sc = grp.sort_values('jst_min_fe')
    session_data[sd] = {
        'jst_min': sc['jst_min'].values.astype(float),
        'jst_min_fe': sc['jst_min_fe'].values.astype(float),
        'open': sc['open'].values.astype(float),
        'high': sc['high'].values.astype(float),
        'low': sc['low'].values.astype(float),
        'close': sc['close'].values.astype(float),
    }
all_sds = sorted(session_data.keys())
print(f'  {len(all_sds)} sessions', flush=True)

# ─── PARAMETERS ──────────────────────────────────────────────────────
range_starts = [360, 420, 480]   # 06:00, 07:00, 08:00
range_durs   = [60, 90, 120, 150, 180]
ema_periods  = [5, 8, 10, 13]
long_ks      = [5, 4, 3]
short_k      = 5  # fixed

exit_defs = [
    ('profit_2.0pct+sl_3pct', 2.0, 3, None),
    ('profit_2.0pct+sl_1pct', 2.0, 1, None),
    ('profit_1.5pct+sl_3pct', 1.5, 3, None),
    ('trail_2.0pct+sl_3pct', None, 3, 2.0),
    ('profit_1.0pct+sl_3pct', 1.0, 3, None),
]

def compute_trade_pnl(direction, ep, post_start, sd, exit_fn):
    """Compute PnL for a trade. post_start = index of first post-entry candle."""
    sd_data = session_data[sd]
    n = len(sd_data['close'])
    if post_start >= n - 1: return None
    
    closes = sd_data['close'][post_start:]
    highs = sd_data['high'][post_start:]
    lows = sd_data['low'][post_start:]
    jst_fe = sd_data['jst_min_fe'][post_start:]
    n2 = len(closes)
    exit_idx = n2 - 1; reason = 'close'
    
    if direction == 'long':
        result = exit_fn(ep, n2, closes, highs, lows, jst_fe)
    else:
        result = short_exit_fn(ep, n2, closes, highs, lows, jst_fe)
    return result

# Build exit function that works on numpy arrays
def make_exit_fn(profit_pct, stop_pct, trail_pct):
    def fn(ep, n, closes, highs, lows, jst_fe):
        exit_idx = n - 1; reason = 'close'
        if stop_pct:
            sl = ep * (1 - stop_pct/100)
            si = np.where(lows <= sl)[0]
            if len(si) > 0 and si[0] < exit_idx:
                exit_idx = si[0]; reason = 'stop'
        if profit_pct:
            tp = ep * (1 + profit_pct/100)
            hi = np.where(highs[:exit_idx+1] >= tp)[0]
            if len(hi) > 0 and hi[0] < exit_idx:
                exit_idx = hi[0]; reason = 'target'
        if trail_pct:
            best = ep; floor = ep * (1 - stop_pct/100) if stop_pct else 0
            sl_t = max(ep * (1 - trail_pct/100), floor)
            for i in range(exit_idx+1):
                if i >= n: break
                if highs[i] > best: best = highs[i]
                sl_t = max(best * (1 - trail_pct/100), floor)
                if lows[i] <= sl_t:
                    exit_idx = i; reason = 'trail'; break
        if reason == 'stop': xp = sl
        elif reason == 'target': xp = tp
        else: xp = closes[min(exit_idx, n-1)]
        return exit_idx, reason, xp
    return fn

def make_short_exit_fn():
    def fn(ep, n, closes, highs, lows, jst_fe):
        exit_idx = n - 1; reason = 'close'
        sl = ep * 1.03
        si = np.where(highs >= sl)[0]
        if len(si) > 0 and si[0] < exit_idx:
            exit_idx = si[0]; reason = 'stop'
        ti = np.where(jst_fe[:exit_idx+1] >= 1800)[0]
        if len(ti) > 0 and ti[0] < exit_idx:
            exit_idx = ti[0]; reason = 'time'
        xp = sl if reason == 'stop' else closes[min(exit_idx, n-1)]
        return exit_idx, reason, xp
    return fn

short_exit_fn = make_short_exit_fn()
long_exit_fns = {name: make_exit_fn(pp, sp, tp) for name, pp, sp, tp in exit_defs}

# ─── PRE-COMPUTE TRADES ──────────────────────────────────────────────
# trade_cache = {(range_start, range_duration, ema_p, long_k, sd)} -> {'long': (ep, post_start), 'short': (ep, post_start)}
# We'll compute per (range_start, range_duration) for speed

def get_range_high_low(sd, rs, rd):
    """Get range high/low from numpy arrays."""
    sd_data = session_data[sd]
    jst = sd_data['jst_min']
    mask = (jst >= rs) & (jst < rs + rd)
    idxs = np.where(mask)[0]
    if len(idxs) < 3: return None, None
    return sd_data['high'][idxs].max(), sd_data['low'][idxs].min()

def get_breakout(sd, rs, rd, direction):
    """Check if breakout happened. Returns True and the break time."""
    sd_data = session_data[sd]
    rh, rl = get_range_high_low(sd, rs, rd)
    if rh is None: return False, None
    range_end = rs + rd
    jst_fe = sd_data['jst_min_fe']
    mask = jst_fe >= range_end
    idxs = np.where(mask)[0]
    if len(idxs) < 2: return False, None
    if direction == 'long':
        highs = sd_data['high']
        brk = np.where(highs > rh)[0]
        brk = brk[brk >= idxs[0]]
        if len(brk) == 0: return False, None
        return True, brk[0]
    else:
        lows = sd_data['low']
        brk = np.where(lows < rl)[0]
        brk = brk[brk >= idxs[0]]
        if len(brk) == 0: return False, None
        return True, brk[0]

def get_entry_for_session(sd, rs, rd, ema_p, k, direction):
    """
    Check EMA filter + breakout. Return (ep, post_start_idx) or None.
    ep = close of 5th 15m candle (entry price)
    post_start_idx = index in session_data of first post-entry candle
    """
    sd_data = session_data[sd]
    jst_fe = sd_data['jst_min_fe']
    
    range_end = rs + rd
    rh, rl = get_range_high_low(sd, rs, rd)
    if rh is None: return None
    
    # Check breakout happened
    if direction == 'long':
        brk_mask = (sd_data['high'] > rh) & (jst_fe >= range_end)
    else:
        brk_mask = (sd_data['low'] < rl) & (jst_fe >= range_end)
    brk_idxs = np.where(brk_mask)[0]
    if len(brk_idxs) == 0: return None
    
    # EMA check: 5 post-range 15m candles
    # Find 15m candle indices that cover range_end onwards
    c15sd = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    post15 = c15sd[c15sd['jst_min_fe'] >= range_end].head(5)
    if len(post15) < 5: return None
    
    col = f'ema{ema_p}'
    if direction == 'short':
        ok = (post15['close'].values < post15[col].values).sum() >= k
    else:
        ok = (post15['close'].values > post15[col].values).sum() >= k
    if not ok: return None
    
    # Entry price = close of 5th 15m candle
    ep = float(post15['close'].iloc[-1])
    entry_time = float(post15['jst_min_fe'].iloc[-1])
    
    # c30 check for short
    if direction == 'short':
        c30_start = range_end
        c30_end = range_end + 30
        c30_mask = (sd_data['jst_min'] >= c30_start) & (sd_data['jst_min'] < c30_end)
        c30_idxs = np.where(c30_mask)[0]
        if len(c30_idxs) < 10: return None
        if sd_data['close'][c30_idxs[-1]] >= sd_data['close'][c30_idxs[0]]:
            return None  # not bearish
    
    # Find entry index in session data (first candle at or after entry_time)
    post_entry_mask = jst_fe >= entry_time
    post_entry_idxs = np.where(post_entry_mask)[0]
    if len(post_entry_idxs) < 2: return None
    post_start = post_entry_idxs[0] + 1  # first candle after entry
    if post_start >= len(sd_data['close']) - 1: return None
    
    return (ep, post_start)

# Pre-compute: for each (rs, rd, ema_p, long_k) get long & short candidate dicts
# Key structure: {(rs, rd, ema_p, long_k)} -> {'long': {sd: (ep, post_start)}, 'short': {sd: (ep, post_start)}}
print('Pre-computing trades...', flush=True)
trade_cache = {}
precompute_total = len(range_starts) * len(range_durs) * len(ema_periods) * len(long_ks)
pre_count = 0

for rs in range_starts:
    for rd in range_durs:
        for ema_p in ema_periods:
            for lk in long_ks:
                pre_count += 1
                if pre_count % 30 == 0:
                    print(f'  {pre_count}/{precompute_total}...', flush=True)
                
                key = (rs, rd, ema_p, lk)
                long_dict = {}
                short_dict = {}
                
                for sd in all_sds:
                    try:
                        long_ret = get_entry_for_session(sd, rs, rd, ema_p, lk, 'long')
                        if long_ret: long_dict[sd] = long_ret
                        short_ret = get_entry_for_session(sd, rs, rd, ema_p, short_k, 'short')
                        if short_ret: short_dict[sd] = short_ret
                    except Exception:
                        continue
                
                trade_cache[key] = {'long': long_dict, 'short': short_dict}

print(f'  Pre-computed {len(trade_cache)} trade sets', flush=True)

# ─── EVALUATE EXITS ──────────────────────────────────────────────────
print('Evaluating exits...', flush=True)
results = []
total = precompute_total * len(exit_defs)
ev_count = 0

for (rs, rd, ema_p, lk), trades in trade_cache.items():
    long_dict = trades['long']
    short_dict = trades['short']
    range_label = f'{rs//60:02d}:{rs%60:02d}-{(rs+rd)//60:02d}:{(rs+rd)%60:02d}'
    
    for en in exit_defs:
        en_name = en[0]
        ev_count += 1
        if ev_count % 100 == 0:
            print(f'  Evaluating {ev_count}/{total}...', flush=True)
        
        long_exit_fn = long_exit_fns[en_name]
        pnl_total = 0.0; wins = 0; ct = 0; lct = 0
        
        for sd in all_sds:
            le = sd in long_dict
            se = sd in short_dict
            if not le and not se: continue
            
            sd_data = session_data[sd]
            
            if le and se:
                le_ep, le_post = long_dict[sd]
                se_ep, se_post = short_dict[sd]
                # Compare by entry time: entry is at le_post-1 vs se_post-1
                le_entry_time = sd_data['jst_min_fe'][le_post - 1] if le_post > 0 else -1
                se_entry_time = sd_data['jst_min_fe'][se_post - 1] if se_post > 0 else -1
                
                if le_entry_time < se_entry_time:
                    ep, post_start = le_ep, le_post
                    ret = long_exit_fn(ep, len(sd_data['close']) - post_start,
                        sd_data['close'][post_start:], sd_data['high'][post_start:],
                        sd_data['low'][post_start:], sd_data['jst_min_fe'][post_start:])
                    _, _, xp = ret
                    pnl = (xp - ep) / ep * 100
                    ct += 1; lct += 1
                    if pnl > 0: wins += 1
                    pnl_total += pnl
                else:
                    ep, post_start = se_ep, se_post
                    ret = short_exit_fn(ep, len(sd_data['close']) - post_start,
                        sd_data['close'][post_start:], sd_data['high'][post_start:],
                        sd_data['low'][post_start:], sd_data['jst_min_fe'][post_start:])
                    _, _, xp = ret
                    pnl = (ep - xp) / ep * 100
                    ct += 1
                    if pnl > 0: wins += 1
                    pnl_total += pnl
            elif le:
                ep, post_start = long_dict[sd]
                ret = long_exit_fn(ep, len(sd_data['close']) - post_start,
                    sd_data['close'][post_start:], sd_data['high'][post_start:],
                    sd_data['low'][post_start:], sd_data['jst_min_fe'][post_start:])
                _, _, xp = ret
                pnl = (xp - ep) / ep * 100
                ct += 1; lct += 1
                if pnl > 0: wins += 1
                pnl_total += pnl
            else:
                ep, post_start = short_dict[sd]
                ret = short_exit_fn(ep, len(sd_data['close']) - post_start,
                    sd_data['close'][post_start:], sd_data['high'][post_start:],
                    sd_data['low'][post_start:], sd_data['jst_min_fe'][post_start:])
                _, _, xp = ret
                pnl = (ep - xp) / ep * 100
                ct += 1
                if pnl > 0: wins += 1
                pnl_total += pnl
        
        if ct > 200:
            results.append({
                'range': range_label, 'rs': rs, 'rd': rd,
                'ema_p': ema_p, 'long_k': lk, 'exit': en_name,
                'trades': ct, 'long': lct, 'short': ct - lct,
                'wr': round(wins/ct*100, 1),
                'avg_r': round(pnl_total/ct, 3),
                'total_r': round(pnl_total, 1),
            })

dfr = pd.DataFrame(results)
print(f'\n{len(dfr)} valid results', flush=True)

# ─── REPORT ──────────────────────────────────────────────────────────
by_range = dfr.groupby('range').agg(
    n=('total_r','count'), best=('total_r','max'), wr_best=('wr','max'),
    avg=('total_r','mean'), avg_wr=('wr','mean'), trades=('trades','mean')
).sort_values('best', ascending=False)

print(f'\n{"="*100}')
print(f'BEST BY RANGE')
print(f'{"="*100}')
for rng, g in by_range.iterrows():
    print(f'{rng:>14s}: best={g["best"]:>+7.1f}R  WR={g["wr_best"]:>5.1f}%  avg={g["avg"]:>+7.1f}R  avgWR={g["avg_wr"]:>5.1f}%  trades={g["trades"]:>5.0f}')

print(f'\n{"="*120}')
print(f'TOP 25 BY TOTAL R')
print(f'{"="*120}')
top25 = dfr.sort_values('total_r', ascending=False).head(25)
for i, (_, r) in enumerate(top25.iterrows()):
    print(f'{i+1:>3d} {r["range"]:>14s} e{r["ema_p"]}_{r["long_k"]}o5 {r["exit"]:>20s} '
          f'T={r["trades"]:>4d} L={r["long"]:>4d} S={r["short"]:>4d} '
          f'WR={r["wr"]:>5.1f}% avg={r["avg_r"]:>+7.3f}R tot={r["total_r"]:>+8.1f}R')

print(f'\n{"="*120}')
print(f'TOP 10 BY WR (>400 TRADES)')
print(f'{"="*120}')
top_wr = dfr[(dfr['trades']>400)].sort_values('wr', ascending=False).head(10)
for i, (_, r) in enumerate(top_wr.iterrows()):
    print(f'{i+1:>3d} {r["range"]:>14s} e{r["ema_p"]}_{r["long_k"]}o5 {r["exit"]:>20s} '
          f'T={r["trades"]:>4d} L={r["long"]:>4d} S={r["short"]:>4d} '
          f'WR={r["wr"]:>5.1f}% avg={r["avg_r"]:>+7.3f}R tot={r["total_r"]:>+8.1f}R')

# Analyze: what is the best range + EMA combo overall?
print(f'\n{"="*100}')
print(f'BEST PER EXIT TYPE')
print(f'{"="*100}')
for en in [e[0] for e in exit_defs]:
    sub = dfr[dfr['exit'] == en].sort_values('total_r', ascending=False)
    if len(sub) > 0:
        b = sub.iloc[0]
        print(f'{en:>22s}: {b["range"]:>14s} e{b["ema_p"]}_{b["long_k"]}o5 '
              f'T={b["trades"]:>4d} WR={b["wr"]:>5.1f}% avg={b["avg_r"]:>+7.3f}R tot={b["total_r"]:>+8.1f}R')

dfr.to_csv(OUT / 'range_optimizer_results.csv', index=False)
print(f'\nDone. {time.time()-t0:.1f}s')
