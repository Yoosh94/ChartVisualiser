"""
Optimized v3: outer loop = sessions, pre-compute all range combos per session.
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

# 15m candles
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

print(f'{len(c15):,} 15m candles', flush=True)

# ─── PARAMS ──────────────────────────────────────────────────────────
range_starts = [360, 420, 480]
range_durs = [60, 90, 120, 150, 180]
ema_periods = [5, 8, 10, 13]
long_ks = [5, 4, 3]
short_k = 5

exit_defs = [
    ('profit_2.0pct+sl_3pct', 2.0, 3, None),
    ('profit_2.0pct+sl_1pct', 2.0, 1, None),
    ('profit_1.5pct+sl_3pct', 1.5, 3, None),
    ('trail_2.0pct+sl_3pct', None, 3, 2.0),
    ('profit_1.0pct+sl_3pct', 1.0, 3, None),
]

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
            for i in range(min(exit_idx+1, n)):
                if highs[i] > best: best = highs[i]
                sl_t = max(best * (1 - trail_pct/100), floor)
                if lows[i] <= sl_t: exit_idx = i; reason = 'trail'; break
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

# ─── BUILD SESSION NUMPY DATA ────────────────────────────────────────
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
print(f'{len(all_sds)} sessions', flush=True)

# ─── PRE-COMPUTE RANGE HIGHS/LOWS for all (sd, rs, rd) ──────────────
print('Pre-computing range highs/lows...', flush=True)
range_cache = {}  # (sd, rs, rd) -> (high, low)
for sd in all_sds:
    sd_data = session_data[sd]
    jst = sd_data['jst_min']
    for rs in range_starts:
        for rd in range_durs:
            mask = (jst >= rs) & (jst < rs + rd)
            idxs = np.where(mask)[0]
            if len(idxs) >= 3:
                range_cache[(sd, rs, rd)] = (sd_data['high'][idxs].max(), sd_data['low'][idxs].min())
print(f'  {len(range_cache)} range entries', flush=True)

# ─── PRE-COMPUTE C15 lookups per session ────────────────────────────
c15_by_sd = {}
for sd in all_sds:
    sub = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    c15_by_sd[sd] = sub
print(f'  {len(c15_by_sd)} c15 lookups', flush=True)

# ─── PRE-COMPUTE ALL TRADES ──────────────────────────────────────────
# For each (sd, rs, rd, ema_p, long_k), store:
# long_trades[(sd, rs, rd, ema_p, lk)] = (ep, post_start)
# short_trades[(sd, rs, rd, ema_p)] = (ep, post_start)  (short uses fixed k=5)
# Also pre-compute entry_time for the timing comparison

print('Pre-computing all trades...', flush=True)
long_trades = {}
short_trades = {}
long_entry_times = {}
short_entry_times = {}

total_pre = len(all_sds) * len(range_starts) * len(range_durs) * len(ema_periods) * len(long_ks)
pre_count = 0

for sd in all_sds:
    sd_data = session_data[sd]
    jst_fe = sd_data['jst_min_fe']
    
    for rs in range_starts:
        for rd in range_durs:
            rkey = (sd, rs, rd)
            if rkey not in range_cache: continue
            rh, rl = range_cache[rkey]
            range_end = rs + rd
            
            # Find post-range 15m candles once
            c15sd = c15_by_sd[sd]
            post15 = c15sd[c15sd['jst_min_fe'] >= range_end].head(5)
            if len(post15) < 5: continue
            
            ep = float(post15['close'].iloc[-1])
            entry_time = float(post15['jst_min_fe'].iloc[-1])
            
            # Entry index in session data
            entry_mask = jst_fe >= entry_time
            entry_idxs = np.where(entry_mask)[0]
            if len(entry_idxs) < 2: continue
            post_start = entry_idxs[0] + 1
            if post_start >= len(sd_data['close']) - 1: continue
            
            # breakout checks
            long_brk = np.where((sd_data['high'] > rh) & (jst_fe >= range_end))[0]
            short_brk = np.where((sd_data['low'] < rl) & (jst_fe >= range_end))[0]
            
            # c30 for short
            c30_start, c30_end = range_end, range_end + 30
            c30_mask = (sd_data['jst_min'] >= c30_start) & (sd_data['jst_min'] < c30_end)
            c30_idxs = np.where(c30_mask)[0]
            short_c30_pass = len(c30_idxs) >= 10 and sd_data['close'][c30_idxs[-1]] < sd_data['close'][c30_idxs[0]]
            
            for ema_p in ema_periods:
                col = f'ema{ema_p}'
                post15_close_vals = post15['close'].values
                post15_ema_vals = post15[col].values
                
                # Short (fixed k=5)
                if len(short_brk) > 0 and short_c30_pass:
                    short_ema_ok = (post15_close_vals < post15_ema_vals).sum() >= short_k
                    if short_ema_ok:
                        skey = (sd, rs, rd, ema_p)
                        short_trades[skey] = (ep, post_start)
                        short_entry_times[skey] = entry_time
                
                for lk in long_ks:
                    if len(long_brk) > 0:
                        long_ema_ok = (post15_close_vals > post15_ema_vals).sum() >= lk
                        if long_ema_ok:
                            lkey = (sd, rs, rd, ema_p, lk)
                            long_trades[lkey] = (ep, post_start)
                            long_entry_times[lkey] = entry_time
                    
                    pre_count += 1

print(f'  {len(short_trades)} short + {len(long_trades)} long trade entries', flush=True)

# ─── EVALUATE EXITS ──────────────────────────────────────────────────
print('Evaluating exits...', flush=True)
results = []
total_eval = len(range_starts) * len(range_durs) * len(ema_periods) * len(long_ks) * len(exit_defs)
ev_count = 0

for rs in range_starts:
    for rd in range_durs:
        range_label = f'{rs//60:02d}:{rs%60:02d}-{(rs+rd)//60:02d}:{(rs+rd)%60:02d}'
        
        for ema_p in ema_periods:
            for lk in long_ks:
                for en in exit_defs:
                    en_name = en[0]
                    ev_count += 1
                    if ev_count % 200 == 0:
                        print(f'  {ev_count}/{total_eval}...', flush=True)
                    
                    long_exit_fn = long_exit_fns[en_name]
                    pnl_total = 0.0; wins = 0; ct = 0; lct = 0
                    
                    for sd in all_sds:
                        lkey = (sd, rs, rd, ema_p, lk)
                        skey = (sd, rs, rd, ema_p)
                        le = lkey in long_trades
                        se = skey in short_trades
                        if not le and not se: continue
                        
                        sd_data = session_data[sd]
                        
                        if le and se:
                            le_time = long_entry_times[lkey]
                            se_time = short_entry_times[skey]
                            
                            if le_time < se_time:
                                ep, post_start = long_trades[lkey]
                                ep_star = sd_data['close'][post_start - 1]
                                ret = long_exit_fn(ep_star, len(sd_data['close']) - post_start,
                                    sd_data['close'][post_start:], sd_data['high'][post_start:],
                                    sd_data['low'][post_start:], sd_data['jst_min_fe'][post_start:])
                                _, _, xp = ret
                                pnl = (xp - ep_star) / ep_star * 100
                            else:
                                ep, post_start = short_trades[skey]
                                ep_star = sd_data['close'][post_start - 1]
                                ret = short_exit_fn(ep_star, len(sd_data['close']) - post_start,
                                    sd_data['close'][post_start:], sd_data['high'][post_start:],
                                    sd_data['low'][post_start:], sd_data['jst_min_fe'][post_start:])
                                _, _, xp = ret
                                pnl = (ep_star - xp) / ep_star * 100
                        elif le:
                            ep, post_start = long_trades[lkey]
                            ep_star = sd_data['close'][post_start - 1]
                            ret = long_exit_fn(ep_star, len(sd_data['close']) - post_start,
                                sd_data['close'][post_start:], sd_data['high'][post_start:],
                                sd_data['low'][post_start:], sd_data['jst_min_fe'][post_start:])
                            _, _, xp = ret
                            pnl = (xp - ep_star) / ep_star * 100
                        else:
                            ep, post_start = short_trades[skey]
                            ep_star = sd_data['close'][post_start - 1]
                            ret = short_exit_fn(ep_star, len(sd_data['close']) - post_start,
                                sd_data['close'][post_start:], sd_data['high'][post_start:],
                                sd_data['low'][post_start:], sd_data['jst_min_fe'][post_start:])
                            _, _, xp = ret
                            pnl = (ep_star - xp) / ep_star * 100
                        
                        ct += 1
                        if le: lct += 1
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
    avg=('total_r','mean'), avg_wr=('wr','mean')
).sort_values('best', ascending=False)

print(f'\n{"="*100}')
print(f'BEST BY RANGE')
print(f'{"="*100}')
for rng, g in by_range.iterrows():
    print(f'{rng:>14s}: best={g["best"]:>+7.1f}R  WR={g["wr_best"]:>5.1f}%  avg={g["avg"]:>+7.1f}R  avgWR={g["avg_wr"]:>5.1f}%')

print(f'\n{"="*110}')
print(f'TOP 25 BY TOTAL R')
print(f'{"="*110}')
top25 = dfr.sort_values('total_r', ascending=False).head(25)
for i, (_, r) in enumerate(top25.iterrows()):
    print(f'{i+1:>3d} {r["range"]:>14s} e{r["ema_p"]}_{r["long_k"]}o5 {r["exit"]:>20s} '
          f'T={r["trades"]:>4d} L={r["long"]:>4d} S={r["short"]:>4d} '
          f'WR={r["wr"]:>5.1f}% avg={r["avg_r"]:>+7.3f}R tot={r["total_r"]:>+8.1f}R')

print(f'\n{"="*110}')
print(f'TOP 10 BY WR (>400 TRADES)')
print(f'{"="*110}')
top_wr = dfr[dfr['trades']>400].sort_values('wr', ascending=False).head(10)
for i, (_, r) in enumerate(top_wr.iterrows()):
    print(f'{i+1:>3d} {r["range"]:>14s} e{r["ema_p"]}_{r["long_k"]}o5 {r["exit"]:>20s} '
          f'T={r["trades"]:>4d} L={r["long"]:>4d} S={r["short"]:>4d} '
          f'WR={r["wr"]:>5.1f}% avg={r["avg_r"]:>+7.3f}R tot={r["total_r"]:>+8.1f}R')

print(f'\n{"="*80}')
print(f'BEST PER EXIT TYPE')
print(f'{"="*80}')
for en in [e[0] for e in exit_defs]:
    sub = dfr[dfr['exit'] == en].sort_values('total_r', ascending=False)
    if len(sub) > 0:
        b = sub.iloc[0]
        print(f'{en:>22s}: {b["range"]:>14s} e{b["ema_p"]}_{b["long_k"]}o5 '
              f'T={b["trades"]:>4d} WR={b["wr"]:>5.1f}% avg={b["avg_r"]:>+7.3f}R tot={b["total_r"]:>+8.1f}R')

dfr.to_csv(OUT / 'range_optimizer_results.csv', index=False)
print(f'\nSaved. Done. {time.time()-t0:.1f}s')
