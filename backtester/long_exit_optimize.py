"""
Optimize long exits in combined 1-trade/day framework.
Short: fixed S2 (break_2h_low + ema5_5of5_short + c30_bearish + sl_3pct + time_06).
Long: break_asia_high + EMA filter + variable exit.
Try multiple EMA periods/thresholds + exit types.
"""
import pandas as pd, numpy as np, time, sys, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')
sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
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

data['15m_key'] = data['jst'].dt.floor('15min')
data['jst_min_fe'] = data['jst_min'].astype(float)
for sd, grp in data.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    if roll.any(): data.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440

# 15m candles with all EMAs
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

for ep in [5, 8, 10, 13, 20]:
    c15[f'ema{ep}'] = c15.groupby('session_date')['close'].transform(
        lambda x: x.ewm(span=ep, adjust=False).mean())

print(f'  {len(c15):,} candles', flush=True)

T07, T09 = 420, 540

# ─── SESSION DATA ─────────────────────────────────────────────────────
sessions = {}
asia_cache = {}
for sd, grp in data.groupby('session_date'):
    sc = grp.sort_values('jst_min_fe').reset_index(drop=True)
    sessions[sd] = sc
    asi = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(asi) >= 3:
        asia_cache[sd] = {'high': asi['high'].max(), 'low': asi['low'].min()}

# ─── SHORT DATA (pre-compute once) ────────────────────────────────────
short_data = {}  # sd -> {eidx, ep}
short_sds_all = set()
for sd, sc in sessions.items():
    if sd not in asia_cache: continue
    asia_low = asia_cache[sd]['low']
    posts = sc[sc['jst_min'] >= T09]
    if len(posts) < 5: continue
    brk = posts[posts['low'] < asia_low]
    if len(brk) == 0: continue
    eidx = brk.index[0]
    ep = sc.loc[eidx, 'open']

    # Short EMA filter: EMA5, 5 of 5 candles below EMA5
    sc15 = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    post9 = sc15[sc15['jst_min_fe'] >= T09].head(5)
    if len(post9) < 5: continue
    if not (post9['close'] < post9['ema5']).all(): continue

    # c30 bearish
    c30 = sc[(sc['jst_min']>=540)&(sc['jst_min']<570)]
    if not (len(c30) >= 3 and c30.iloc[-1].close < c30.iloc[0].open): continue

    short_data[sd] = {'eidx': eidx, 'ep': ep}
    short_sds_all.add(sd)

print(f'Short: {len(short_data)} sessions', flush=True)

# ─── EXIT FUNCTIONS ───────────────────────────────────────────────────
def make_exit(etype, profit_pct=None, stop_pct=3, trail_pct=None, time_min=None):
    def exit_fn(ep, post, direction):
        closes = post['close'].values; highs = post['high'].values; lows = post['low'].values
        jst_fe = post['jst_min_fe'].values; n = len(closes)
        exit_idx = n-1; reason = 'close'

        # Stop (always applied if stop_pct is set)
        if stop_pct:
            if direction == 'long':
                sl = ep * (1 - stop_pct/100)
                si = np.where(lows <= sl)[0]
            else:
                sl = ep * (1 + stop_pct/100)
                si = np.where(highs >= sl)[0]
            if len(si) > 0 and si[0] < exit_idx:
                exit_idx = si[0]; reason = 'stop'

        # Profit target
        if etype == 'profit' and profit_pct:
            if direction == 'long':
                tp = ep * (1 + profit_pct/100)
                hi = np.where(highs[:exit_idx+1] >= tp)[0]
            else:
                tp = ep * (1 - profit_pct/100)
                hi = np.where(lows[:exit_idx+1] <= tp)[0]
            if len(hi) > 0 and hi[0] < exit_idx:
                exit_idx = hi[0]; reason = 'target'

        # Trailing stop
        if etype == 'trail' and trail_pct:
            if direction == 'long':
                best = ep
                sl_trail = ep * (1 - trail_pct/100)
                if stop_pct:
                    sl_floor = ep * (1 - stop_pct/100)
                else:
                    sl_floor = 0
                sl_thresh = max(sl_trail, sl_floor)
                for i in range(exit_idx+1):
                    if highs[i] > best: best = highs[i]
                    sl_thresh = max(best * (1 - trail_pct/100), sl_floor if stop_pct else 0)
                    if lows[i] <= sl_thresh:
                        exit_idx = i; reason = 'trail'; break
            else:
                best = ep
                sl_trail = ep * (1 + trail_pct/100)
                if stop_pct:
                    sl_ceil = ep * (1 + stop_pct/100)
                else:
                    sl_ceil = float('inf')
                sl_thresh = min(sl_trail, sl_ceil)
                for i in range(exit_idx+1):
                    if lows[i] < best: best = lows[i]
                    sl_thresh = min(best * (1 + trail_pct/100), sl_ceil if stop_pct else float('inf'))
                    if highs[i] >= sl_thresh:
                        exit_idx = i; reason = 'trail'; break

        # Time exit
        if etype == 'time' and time_min:
            ti = np.where(jst_fe[:exit_idx+1] >= time_min)[0]
            if len(ti) > 0 and ti[0] < exit_idx:
                exit_idx = ti[0]; reason = 'time'

        xp = closes[exit_idx]
        if reason == 'stop':
            xp = sl if direction == 'long' else sl
        elif reason == 'target':
            xp = tp
        return exit_idx, reason, xp
    return exit_fn

exit_configs = {}
for stop in [1, 3]:
    # Profit target combos
    for pt in [0.3, 0.5, 1.0, 1.5, 2.0]:
        exit_configs[f'profit_{pt}pct+sl_{stop}pct'] = make_exit('profit', profit_pct=pt, stop_pct=stop)
    # Trailing stop combos
    for tl in [0.3, 0.5, 1.0, 2.0]:
        exit_configs[f'trail_{tl}pct+sl_{stop}pct'] = make_exit('trail', trail_pct=tl, stop_pct=stop)
# Time exits
exit_configs['time_17+sl_3pct'] = make_exit('time', time_min=1020, stop_pct=3)
exit_configs['time_18+sl_3pct'] = make_exit('time', time_min=1080, stop_pct=3)
exit_configs['time_20+sl_3pct'] = make_exit('time', time_min=1200, stop_pct=3)
exit_configs['time_06+sl_3pct'] = make_exit('time', time_min=1800, stop_pct=3)

print(f'Exit configs: {len(exit_configs)}', flush=True)

# ─── SHORT SIM (same for all) ─────────────────────────────────────────
def sim_short(sd, sc, eidx, ep):
    post = sc.iloc[eidx+1:].reset_index(drop=True)
    if len(post) < 2: return None
    exit_fn = exit_configs['time_06+sl_3pct']
    _, reason, xp = exit_fn(ep, post, 'short')
    pnl = (ep - xp) / ep * 100
    return pnl

# ─── LONG ENTRY CHECK ─────────────────────────────────────────────────
def long_available(sd, sc, ema_p, ema_k):
    if sd not in asia_cache: return None
    asia_high = asia_cache[sd]['high']
    posts = sc[sc['jst_min'] >= T09]
    if len(posts) < 5: return None
    brk = posts[posts['high'] > asia_high]
    if len(brk) == 0: return None
    eidx = brk.index[0]
    # EMA filter
    sc15 = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    post9 = sc15[sc15['jst_min_fe'] >= T09].head(5)
    if len(post9) < 5: return None
    col = f'ema{ema_p}'
    if (post9['close'] > post9[col]).sum() < ema_k:
        return None
    return eidx

# ─── RUN ALL COMBOS ──────────────────────────────────────────────────
ema_periods = [5, 8, 10, 13, 20]
ema_k_vals = [5, 4, 3]
all_sds = sorted(set(sessions.keys()))
n_sessions = len(all_sds)

results = []
total_combos = len(ema_periods) * len(ema_k_vals) * len(exit_configs)
combo = 0

for ema_p in ema_periods:
    for ema_k in ema_k_vals:
        # Pre-compute long availability for all sessions
        long_avail = {}
        for sd, sc in sessions.items():
            ret = long_available(sd, sc, ema_p, ema_k)
            if ret is not None:
                long_avail[sd] = ret

        for en, exit_fn in exit_configs.items():
            combo += 1
            if combo % 40 == 0:
                print(f'  {combo}/{total_combos}...', flush=True)

            total_pnl = 0.0; wins = 0; ct = 0
            lct = 0

            for sd in all_sds:
                sc = sessions[sd]
                long_ready = sd in long_avail
                short_ready = sd in short_data

                if not long_ready and not short_ready:
                    continue

                # Determine first trigger
                take_long = False
                if long_ready and short_ready:
                    # Both available — compare entry idx
                    le_idx = long_avail[sd]
                    se_idx = short_data[sd]['eidx']
                    take_long = le_idx < se_idx
                elif long_ready:
                    take_long = True

                if take_long:
                    eidx = long_avail[sd]
                    ep = sc.loc[eidx, 'open']
                    post = sc.iloc[eidx+1:].reset_index(drop=True)
                    if len(post) < 2: continue
                    _, _, xp = exit_fn(ep, post, 'long')
                    pnl = (xp - ep) / ep * 100
                    ct += 1; lct += 1
                    total_pnl += pnl
                    if pnl > 0: wins += 1
                else:
                    eidx, ep = short_data[sd]['eidx'], short_data[sd]['ep']
                    pnl = sim_short(sd, sc, eidx, ep)
                    if pnl is None: continue
                    ct += 1
                    total_pnl += pnl
                    if pnl > 0: wins += 1

            if ct > 0:
                results.append({
                    'ema_period': ema_p, 'ema_k': ema_k,
                    'exit_name': en,
                    'trades': ct, 'long_trades': lct,
                    'short_trades': ct - lct,
                    'wr': round(wins/ct*100, 1),
                    'avg_pnl': round(total_pnl/ct, 3),
                    'total_pnl': round(total_pnl, 1),
                })

dfr = pd.DataFrame(results)
print(f'\nCompleted {len(dfr)} combos with trades.', flush=True)

# ─── TOP 30 BY TOTAL PNL ──────────────────────────────────────────────
pd.set_option('display.max_columns', 15)
pd.set_option('display.width', 200)
print(f'\n{"="*95}')
print(f'TOP 30 COMBINATIONS BY TOTAL PNL')
print(f'{"="*95}')
top30 = dfr.sort_values('total_pnl', ascending=False).head(30)
print(f'{"#":>3s} {"EMA":>8s} {"Exit":>20s} {"T":>5s} {"L":>4s} {"S":>4s} {"WR":>5s} {"AvgR":>7s} {"TotalR":>7s}')
print(f'-'*95)
for i, (_, r) in enumerate(top30.iterrows()):
    print(f'{i+1:>3d} {"e"+str(r["ema_period"])+"_"+str(r["ema_k"])+"o5":>8s} {r["exit_name"]:>20s} '
          f'{r["trades"]:>5d} {r["long_trades"]:>4d} {r["short_trades"]:>4d} '
          f'{r["wr"]:>5.1f}% {r["avg_pnl"]:>+7.3f}R {r["total_pnl"]:>+7.1f}R')

# ─── TOP BY WR (>400 TRADES) ──────────────────────────────────────────
print(f'\n{"="*95}')
print(f'TOP 15 BY WIN RATE (>400 TRADES)')
print(f'{"="*95}')
top_wr = dfr[dfr['trades'] > 400].sort_values('wr', ascending=False).head(15)
print(f'{"#":>3s} {"EMA":>8s} {"Exit":>20s} {"T":>5s} {"L":>4s} {"S":>4s} {"WR":>5s} {"AvgR":>7s} {"TotalR":>7s}')
print(f'-'*95)
for i, (_, r) in enumerate(top_wr.iterrows()):
    print(f'{i+1:>3d} {"e"+str(r["ema_period"])+"_"+str(r["ema_k"])+"o5":>8s} {r["exit_name"]:>20s} '
          f'{r["trades"]:>5d} {r["long_trades"]:>4d} {r["short_trades"]:>4d} '
          f'{r["wr"]:>5.1f}% {r["avg_pnl"]:>+7.3f}R {r["total_pnl"]:>+7.1f}R')

# ─── SUMMARY BY EXIT TYPE ─────────────────────────────────────────────
print(f'\n{"="*75}')
print(f'SUMMARY BY EXIT TYPE (across all EMA configs)')
print(f'{"="*75}')
grp = dfr.groupby('exit_name').agg(
    n=('exit_name','count'), avg_wr=('wr','mean'),
    best_total=('total_pnl','max'), avg_total=('total_pnl','mean'),
    avg_trades=('trades','mean'), avg_long=('long_trades','mean'),
).sort_values('best_total', ascending=False)
for en, g in grp.iterrows():
    print(f'{en:>20s}: avg WR={g["avg_wr"]:5.1f}%  best={g["best_total"]:>+7.1f}R  '
          f'avg={g["avg_total"]:>+7.1f}R  trades={g["avg_trades"]:>5.0f}  L={g["avg_long"]:>5.0f}')

# ─── TOP 5 LONG-STRATEGIES BY COUNT ──────────────────────────────────
print(f'\n{"="*95}')
print(f'TOP 10 — HIGH TOTAL, MAX 500 TRADES (target: high precision)')
print(f'{"="*95}')
top_precise = dfr[dfr['trades'] <= 500].sort_values('total_pnl', ascending=False).head(10)
if len(top_precise) > 0:
    print(f'{"#":>3s} {"EMA":>8s} {"Exit":>20s} {"T":>5s} {"L":>4s} {"S":>4s} {"WR":>5s} {"AvgR":>7s} {"TotalR":>7s}')
    print(f'-'*95)
    for i, (_, r) in enumerate(top_precise.iterrows()):
        print(f'{i+1:>3d} {"e"+str(r["ema_period"])+"_"+str(r["ema_k"])+"o5":>8s} {r["exit_name"]:>20s} '
              f'{r["trades"]:>5d} {r["long_trades"]:>4d} {r["short_trades"]:>4d} '
              f'{r["wr"]:>5.1f}% {r["avg_pnl"]:>+7.3f}R {r["total_pnl"]:>+7.1f}R')

print(f'\nDone. {time.time()-t0:.1f}s')
