"""
Full optimizer: range config × EMA config × exit config.
Entry at 15m candle 5 close (post-range), not at breakout price.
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

# Forward-adjusted minutes (continuous across days)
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

# Pre-compute EMAs for all periods
for ep in [5, 8, 10, 13]:
    c15[f'ema{ep}'] = c15.groupby('session_date')['close'].transform(
        lambda x: x.ewm(span=ep, adjust=False).mean())

print(f'  {len(c15):,} 15m candles', flush=True)

# ─── SESSION DATA ─────────────────────────────────────────────────────
sessions = {}  # sd -> 1m df
for sd, grp in data.groupby('session_date'):
    sessions[sd] = grp.sort_values('jst_min_fe').reset_index(drop=True)
all_sds = sorted(sessions.keys())
print(f'  {len(all_sds)} sessions', flush=True)

# ─── PARAMETERS TO TEST ──────────────────────────────────────────────
range_starts = [360, 420, 480]   # 06:00, 07:00, 08:00
range_durs   = [60, 90, 120, 150, 180]  # 1h, 1.5h, 2h, 2.5h, 3h
ema_periods  = [5, 8, 10, 13]
long_ks      = [5, 4, 3]
short_ks     = [5]  # short stays strict

# Exit configs: (name, profit%, stop%, trail%, time_min)
# None = not used
exit_defs = [
    ('profit_2.0pct+sl_3pct', 2.0, 3, None, None),
    ('profit_2.0pct+sl_1pct', 2.0, 1, None, None),
    ('profit_1.5pct+sl_3pct', 1.5, 3, None, None),
    ('trail_2.0pct+sl_3pct', None, 3, 2.0, None),
    ('profit_1.0pct+sl_3pct', 1.0, 3, None, None),
]

# Short exits (fixed for short side)
short_exit = (None, 3, None, 1800)  # profit_pct, stop_pct, trail_pct, time_min

def make_exit_fn(profit_pct, stop_pct, trail_pct, time_min):
    """Returns (exit_idx, reason, xp) for a long trade."""
    def fn(ep, post):
        closes = post['close'].values; highs = post['high'].values; lows = post['low'].values
        jst_fe = post['jst_min_fe'].values; n = len(closes)
        exit_idx = n-1; reason = 'close'

        # Stop
        if stop_pct:
            sl = ep * (1 - stop_pct/100)
            si = np.where(lows <= sl)[0]
            if len(si) > 0 and si[0] < exit_idx:
                exit_idx = si[0]; reason = 'stop'

        # Profit target
        if profit_pct:
            tp = ep * (1 + profit_pct/100)
            hi = np.where(highs[:exit_idx+1] >= tp)[0]
            if len(hi) > 0 and hi[0] < exit_idx:
                exit_idx = hi[0]; reason = 'target'

        # Trailing stop
        if trail_pct:
            best = ep
            floor = ep * (1 - stop_pct/100) if stop_pct else 0
            sl_t = max(ep * (1 - trail_pct/100), floor)
            for i in range(exit_idx+1):
                if highs[i] > best: best = highs[i]
                sl_t = max(best * (1 - trail_pct/100), floor)
                if lows[i] <= sl_t:
                    exit_idx = i; reason = 'trail'
                    break

        # Time exit
        if time_min:
            ti = np.where(jst_fe[:exit_idx+1] >= time_min)[0]
            if len(ti) > 0 and ti[0] < exit_idx:
                exit_idx = ti[0]; reason = 'time'

        if reason == 'stop':
            xp = sl
        elif reason == 'target':
            xp = tp
        elif reason == 'trail':
            xp = closes[exit_idx]
        else:
            xp = closes[exit_idx]
        return exit_idx, reason, xp
    return fn

def make_short_exit_fn(profit_pct, stop_pct, trail_pct, time_min):
    """Short exit: stop above entry, time exit."""
    def fn(ep, post):
        closes = post['close'].values; highs = post['high'].values; lows = post['low'].values
        jst_fe = post['jst_min_fe'].values; n = len(closes)
        exit_idx = n-1; reason = 'close'

        if stop_pct:
            sl = ep * (1 + stop_pct/100)
            si = np.where(highs >= sl)[0]
            if len(si) > 0 and si[0] < exit_idx:
                exit_idx = si[0]; reason = 'stop'

        if profit_pct:
            tp = ep * (1 - profit_pct/100)
            hi = np.where(lows[:exit_idx+1] <= tp)[0]
            if len(hi) > 0 and hi[0] < exit_idx:
                exit_idx = hi[0]; reason = 'target'

        if trail_pct:
            best = ep
            ceil = ep * (1 + stop_pct/100) if stop_pct else float('inf')
            sl_t = min(ep * (1 + trail_pct/100), ceil)
            for i in range(exit_idx+1):
                if lows[i] < best: best = lows[i]
                sl_t = min(best * (1 + trail_pct/100), ceil)
                if highs[i] >= sl_t:
                    exit_idx = i; reason = 'trail'; break

        if time_min:
            ti = np.where(jst_fe[:exit_idx+1] >= time_min)[0]
            if len(ti) > 0 and ti[0] < exit_idx:
                exit_idx = ti[0]; reason = 'time'

        if reason == 'stop':
            xp = sl
        elif reason == 'target':
            xp = tp
        else:
            xp = closes[exit_idx]
        return exit_idx, reason, xp
    return fn

# Build exit function maps
long_exit_fns = {name: make_exit_fn(pp, sp, tp, tm) for name, pp, sp, tp, tm in exit_defs}
short_exit_fn = make_short_exit_fn(*short_exit)

# ─── RANGE BREAKOUT CHECK ────────────────────────────────────────────
def check_breakout(sc, range_start, range_end, direction):
    """
    Check if price broke the range after range_end.
    Returns (entry_idx in sc, break_price) or None.
    Works on the 1m data.
    """
    range_slice = sc[(sc['jst_min'] >= range_start) & (sc['jst_min'] < range_end)]
    if len(range_slice) < range_end - range_start - 1:  # expect ~1 per min
        return None
    range_high = range_slice['high'].max()
    range_low = range_slice['low'].min()
    
    post = sc[sc['jst_min'] >= range_end]
    if direction == 'long':
        brk = post[post['high'] > range_high]
        if len(brk) == 0: return None
        return brk.index[0], range_high
    else:
        brk = post[post['low'] < range_low]
        if len(brk) == 0: return None
        return brk.index[0], range_low

def get_ema_check(c15row, sd, range_end, direction, period, k):
    """
    Check k-of-5 post-range 15m candles vs EMA.
    Candles starting at range_end.
    """
    sc15 = c15row[c15row['session_date'] == sd].sort_values('jst_min_fe')
    post = sc15[sc15['jst_min_fe'] >= range_end].head(5)
    if len(post) < 5: return False, None  # not enough candles
    col = f'ema{period}'
    if direction == 'short':
        ok = (post['close'] < post[col]).sum() >= k
    else:
        ok = (post['close'] > post[col]).sum() >= k
    # Entry price = close of 5th candle (or next open — use close for now)
    ep = post['close'].iloc[-1]
    # Entry time = close time of 5th candle
    entry_jst_min = post['jst_min_fe'].iloc[-1]
    return ok, ep, entry_jst_min, post.index[-1]

def get_c30_check(sc, range_end):
    """Check first 30 min post-range trend for short."""
    c30 = sc[(sc['jst_min'] >= range_end) & (sc['jst_min'] < range_end + 30)]
    if len(c30) < 10: return False
    return c30.iloc[-1].close < c30.iloc[0].open

# ─── RUN ─────────────────────────────────────────────────────────────
results = []
total = len(range_starts) * len(range_durs) * len(ema_periods) * len(long_ks) * len(exit_defs)
combo = 0

for rs in range_starts:
    for rd in range_durs:
        range_end = rs + rd
        # Need 5 15m candles after range_end = 75 min gap
        # Session end is ~1399 min (06:59 = 419 + 1440 = 1859 in fe)
        # range_end + 75 must leave enough session for trading
        range_label = f'{rs//60:02d}:{rs%60:02d}-{range_end//60:02d}:{range_end%60:02d}'

        for ema_p in ema_periods:
            for lk in long_ks:
                # Pre-compute short entries for this range
                short_entries = {}  # sd -> (ep, entry_min, entry_15_idx)
                for sd in all_sds:
                    sc = sessions[sd]
                    brk = check_breakout(sc, rs, range_end, 'short')
                    if brk is None: continue
                    brk_idx, range_low = brk
                    ema_ok, ep, entry_min, entry_15_idx = get_ema_check(c15, sd, range_end, 'short', ema_p, 5)
                    if not ema_ok: continue
                    if not get_c30_check(sc, range_end): continue
                    short_entries[sd] = (ep, entry_min, entry_15_idx, brk_idx)

                # For each exit config
                for en, pp, sp, tp, tm in exit_defs:
                    combo += 1
                    if combo % 100 == 0:
                        print(f'  {combo}/{total}...', flush=True)

                    long_exit_fn = long_exit_fns[en]

                    # Pre-compute long entries
                    long_entries = {}  # sd -> (ep, entry_min, entry_15_idx)
                    for sd in all_sds:
                        sc = sessions[sd]
                        brk = check_breakout(sc, rs, range_end, 'long')
                        if brk is None: continue
                        brk_idx, range_high = brk
                        ema_ok, ep, entry_min, entry_15_idx = get_ema_check(c15, sd, range_end, 'long', ema_p, lk)
                        if not ema_ok: continue
                        long_entries[sd] = (ep, entry_min, entry_15_idx)

                    def get_entry_ep(sc, entry_min_col, ep):
                        """Get EP and post data for a trade."""
                        entry_min = entry_min_col
                        entry_loc = sc[sc['jst_min_fe'] >= entry_min]
                        if len(entry_loc) < 2: return None, None
                        eidx = entry_loc.index[0]
                        post = sc.iloc[eidx+1:].reset_index(drop=True)
                        if len(post) < 2: return None, None
                        return ep, post

                    # Combined strategy: 1 trade/day, first trigger wins
                    pnl_total = 0.0; wins = 0; ct = 0; lct = 0
                    for sd in all_sds:
                        le = sd in long_entries
                        se = sd in short_entries
                        if not le and not se: continue

                        sc = sessions[sd]

                        if le and se:
                            # Both — first trigger by entry time (entry_min)
                            le_ep, le_min, _ = long_entries[sd]
                            se_ep, se_min, _, _ = short_entries[sd]
                            if le_min < se_min:
                                ep, post = get_entry_ep(sc, le_min, le_ep)
                                if post is None: continue
                                _, _, xp = long_exit_fn(ep, post)
                                pnl = (xp - ep) / ep * 100
                                ct += 1; lct += 1
                                if pnl > 0: wins += 1
                                pnl_total += pnl
                            else:
                                ep, post = get_entry_ep(sc, se_min, se_ep)
                                if post is None: continue
                                _, _, xp = short_exit_fn(ep, post)
                                pnl = (ep - xp) / ep * 100
                                ct += 1
                                if pnl > 0: wins += 1
                                pnl_total += pnl
                        elif le:
                            ep, entry_min, _ = long_entries[sd]
                            ep_final, post = get_entry_ep(sc, entry_min, ep)
                            if post is None: continue
                            _, _, xp = long_exit_fn(ep_final, post)
                            pnl = (xp - ep_final) / ep_final * 100
                            ct += 1; lct += 1
                            if pnl > 0: wins += 1
                            pnl_total += pnl
                        else:
                            ep, entry_min, _, _ = short_entries[sd]
                            ep_final, post = get_entry_ep(sc, entry_min, ep)
                            if post is None: continue
                            _, _, xp = short_exit_fn(ep_final, post)
                            pnl = (ep_final - xp) / ep_final * 100
                            ct += 1
                            if pnl > 0: wins += 1
                            pnl_total += pnl

                    if ct > 300:  # only report strategies with enough trades
                        results.append({
                            'range': range_label, 'range_start': rs, 'range_end': range_end,
                            'ema_p': ema_p, 'long_k': lk, 'exit': en,
                            'trades': ct, 'long_trades': lct, 'short_trades': ct - lct,
                            'wr': round(wins/ct*100, 1),
                            'avg_pnl': round(pnl_total/ct, 3),
                            'total_pnl': round(pnl_total, 1),
                        })

dfr = pd.DataFrame(results)
print(f'\n{len(dfr)} valid combos ({combo} tested)', flush=True)

# ─── REPORT ───────────────────────────────────────────────────────────
by_range = dfr.groupby('range').agg(
    n=('total_pnl','count'),
    best_total=('total_pnl','max'),
    best_wr=('wr','max'),
    avg_total=('total_pnl','mean'),
    avg_wr=('wr','mean'),
    avg_trades=('trades','mean'),
).sort_values('best_total', ascending=False)

print(f'\n{"="*100}')
print(f'BEST BY RANGE CONFIGURATION')
print(f'{"="*100}')
for rng, g in by_range.iterrows():
    print(f'{rng:>14s}: best={g["best_total"]:>+7.1f}R  bestWR={g["best_wr"]:>5.1f}%  avg={g["avg_total"]:>+7.1f}R  avgWR={g["avg_wr"]:>5.1f}%  n={g["n"]:>3d}')

# Top 25 overall
print(f'\n{"="*120}')
print(f'TOP 25 COMBINATIONS BY TOTAL PNL')
print(f'{"="*120}')
top25 = dfr.sort_values('total_pnl', ascending=False).head(25)
print(f'{"#":>3s} {"Range":>14s} {"EMA":>6s} {"Exit":>20s} {"T":>5s} {"L":>4s} {"WR":>5s} {"AvgR":>7s} {"TotalR":>8s}')
print(f'-'*120)
for i, (_, r) in enumerate(top25.iterrows()):
    print(f'{i+1:>3d} {r["range"]:>14s} e{r["ema_p"]}_{r["long_k"]}o5 '
          f'{r["exit"]:>20s} {r["trades"]:>5d} {r["long_trades"]:>4d} '
          f'{r["wr"]:>5.1f}% {r["avg_pnl"]:>+7.3f}R {r["total_pnl"]:>+8.1f}R')

# Top by WR (>400 trades)
print(f'\n{"="*120}')
print(f'TOP 15 BY WIN RATE (>400 TRADES)')
print(f'{"="*120}')
top_wr = dfr[dfr['trades']>400].sort_values('wr', ascending=False).head(15)
print(f'{"#":>3s} {"Range":>14s} {"EMA":>6s} {"Exit":>20s} {"T":>5s} {"L":>4s} {"WR":>5s} {"AvgR":>7s} {"TotalR":>8s}')
print(f'-'*120)
for i, (_, r) in enumerate(top_wr.iterrows()):
    print(f'{i+1:>3d} {r["range"]:>14s} e{r["ema_p"]}_{r["long_k"]}o5 '
          f'{r["exit"]:>20s} {r["trades"]:>5d} {r["long_trades"]:>4d} '
          f'{r["wr"]:>5.1f}% {r["avg_pnl"]:>+7.3f}R {r["total_pnl"]:>+8.1f}R')

# ─── SAVE ─────────────────────────────────────────────────────────────
dfr.to_csv(OUT / 'range_optimizer_results.csv', index=False)
print(f'\nSaved: range_optimizer_results.csv')
print(f'Done. {time.time()-t0:.1f}s')
