"""
Analyze losing days on 08:00-09:00 long strategy.
Find filters to cancel losing trades.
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

# 15m candles for EMA
data['15m_key'] = data['jst'].dt.floor('15min')
c15 = data.groupby(['session_date','15m_key']).agg(
    jst=('jst','first'), open=('open','first'),
    high=('high','max'), low=('low','min'),
    close=('close','last'), volume=('volume','sum'),
).reset_index()
c15['jst_min'] = c15['jst'].dt.hour * 60 + c15['jst'].dt.minute
for sd, grp in c15.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    c15.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440
for ep in [5, 8, 10, 13, 20]:
    c15[f'ema{ep}'] = c15.groupby('session_date')['close'].transform(
        lambda x: x.ewm(span=ep, adjust=False).mean())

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
    }
all_sds = sorted(session_np.keys())

# ─── RUN BASE STRATEGY ──────────────────────────────────────────────
RS, RD = 480, 60  # 08:00-09:00
RE = RS + RD
TARGET_PCT, STOP_PCT = 3.0, 0.5
HIT_NONE = 10**9

trades = []  # list of dicts with features

for sd in all_sds:
    sd_data = session_np[sd]
    jst = sd_data['jst']; opn = sd_data['open']
    high = sd_data['high']; low = sd_data['low']
    close = sd_data['close']; jst_fe = sd_data['jst_fe']
    n = len(high)
    
    # Range
    mask = (jst >= RS) & (jst < RE)
    idxs = np.where(mask)[0]
    if len(idxs) < 3: continue
    rh = float(high[idxs].max())
    rl = float(low[idxs].min())
    ro = float(opn[idxs[0]])  # range open (first candle in range)
    if rh == rl: continue
    
    range_width = (rh - rl) / rl * 100  # % width
    
    # Long breakout
    post_idx = np.where(jst >= RE)[0]
    if len(post_idx) == 0: continue
    post_start = int(post_idx[0])
    lb = np.where(high > rh)[0]
    lb = lb[lb >= post_start]
    if len(lb) == 0 or lb[0] >= n - 2: continue
    ei = int(lb[0])
    entry_jst = float(jst_fe[ei])
    
    # Entry price (avg of breakout candle close + open)
    ep = (float(close[ei]) + float(opn[ei])) / 2
    start = ei + 1
    if start >= n - 1: continue
    
    # Pre-compute exit
    clos = close[start:]; hgh = high[start:]; lw = low[start:]
    n_rem = len(clos); exit_i = n_rem - 1; reason = 'close'
    
    # Target: 3%
    tp = ep * (1 + TARGET_PCT / 100)
    ti = np.where(hgh >= tp)[0]
    if len(ti) > 0 and ti[0] < exit_i:
        exit_i = ti[0]; reason = 'target'
    
    # Stop: 0.5%
    sl = ep * (1 - STOP_PCT / 100)
    si = np.where(lw <= sl)[0]
    if len(si) > 0 and si[0] < exit_i:
        exit_i = si[0]; reason = 'stop'
    
    xp = sl if reason == 'stop' else (tp if reason == 'target' else clos[min(exit_i, n_rem-1)])
    pnl = (xp - ep) / ep * 100
    r = pnl / STOP_PCT
    
    # ─── FEATURES ─────────────────────────────────────────────────
    # Day of week
    dow = pd.Timestamp(sd).dayofweek  # 0=Mon
    
    # Prior session data
    sd_idx = all_sds.index(sd)
    prior_sd = all_sds[sd_idx - 1] if sd_idx > 0 else None
    
    prior_pnl = None
    prior_range_width = None
    prior_roc = None
    if prior_sd:
        pdata = session_np[prior_sd]
        pclose_end = float(pdata['close'][-1])
        popen_start = float(pdata['open'][0])
        prior_roc = (pclose_end - popen_start) / popen_start * 100
        
        # Prior day's 08:00-09:00 range
        pmask = (pdata['jst'] >= RS) & (pdata['jst'] < RE)
        pidx = np.where(pmask)[0]
        if len(pidx) >= 3:
            prior_range_width = (float(pdata['high'][pidx].max()) - float(pdata['low'][pidx].min())) / float(pdata['low'][pidx].min()) * 100
    
    # Range position: where is the open relative to range?
    range_open_pct = (ro - rl) / (rh - rl) * 100 if rh > rl else 50
    
    # Breakout speed: minutes after range end
    breakout_min = entry_jst - RE
    
    # First 15m candle after break: bullish?
    post15 = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    after_entry = post15[post15['jst_min_fe'] >= entry_jst].head(3)
    first_15m_bull = False
    first_30m_bull = False
    if len(after_entry) >= 2:
        first_15m_bull = after_entry.iloc[0].close > after_entry.iloc[0].open
    if len(after_entry) >= 3:
        c30 = after_entry.head(2)
        first_30m_bull = c30.iloc[-1].close > c30.iloc[0].open
    
    # EMA filter at entry
    pre_entry = post15[post15['jst_min_fe'] < entry_jst].tail(5)
    ema5_bull = False
    ema8_bull = False
    ema10_bull = False
    ema20_bull = False
    if len(pre_entry) >= 3:
        ema5_bull = (pre_entry['close'] > pre_entry['ema5']).sum() >= 3
        ema8_bull = (pre_entry['close'] > pre_entry['ema8']).sum() >= 3
        ema10_bull = (pre_entry['close'] > pre_entry['ema10']).sum() >= 3
        ema20_bull = (pre_entry['close'] > pre_entry['ema20']).sum() >= 3
    
    # 09:00-09:30 bull candle (like the c30 filter for short)
    c30_pre = post15[post15['jst_min_fe'] < 570]
    c30_pre = c30_pre[c30_pre['jst_min_fe'] >= 540]
    c30_bull = False
    if len(c30_pre) >= 2:
        c30_bull = c30_pre.iloc[-1].close > c30_pre.iloc[0].open
    
    # First 5 post-09:00 EMA check (like the original EMA filter)
    pp9 = post15[post15['jst_min_fe'] >= 540].head(5)
    ema5_4of5_bull = False
    ema10_4of5_bull = False
    if len(pp9) >= 5:
        ema5_4of5_bull = (pp9['close'].values > pp9['ema5'].values).sum() >= 4
        ema10_4of5_bull = (pp9['close'].values > pp9['ema10'].values).sum() >= 4
    
    # Month
    month = pd.Timestamp(sd).month
    
    trade = {
        'sd': sd, 'year': int(str(sd)[:4]),
        'r': round(r, 3), 'won': r > 0, 'reason': reason,
        'range_width': round(range_width, 3),
        'range_open_pct': round(range_open_pct, 1),
        'breakout_min': round(breakout_min, 1),
        'dow': dow, 'month': month,
        'prior_roc': round(prior_roc, 3) if prior_roc is not None else 0,
        'prior_range_width': round(prior_range_width, 3) if prior_range_width is not None else -1,
        'first_15m_bull': first_15m_bull,
        'first_30m_bull': first_30m_bull,
        'ema5_bull': ema5_bull, 'ema8_bull': ema8_bull,
        'ema10_bull': ema10_bull, 'ema20_bull': ema20_bull,
        'c30_bull': c30_bull,
        'ema5_4of5_bull': ema5_4of5_bull,
        'ema10_4of5_bull': ema10_4of5_bull,
        'priorsd': prior_sd,
    }
    trades.append(trade)

df = pd.DataFrame(trades)
arr = df['r'].values

print(f'\nBase strategy: {len(df)} trades, WR={(arr>0).mean()*100:.1f}%, avg={arr.mean():+.3f}R, tot={arr.sum():+.1f}R')
print(f'Target hits: {(df["reason"]=="target").sum()}, Stops: {(df["reason"]=="stop").sum()}, Close: {(df["reason"]=="close").sum()}')

# ─── FILTER ANALYSIS ─────────────────────────────────────────────────
print(f'\n{"="*90}')
print(f'INDIVIDUAL FILTER ANALYSIS')
print(f'{"="*90}')

filters_to_test = []

# 1. Range width
for p in [10, 20, 25, 30, 35, 40, 50, 60, 70, 80]:
    filters_to_test.append(('range_width_lt_p'+str(p), df['range_width'] < np.percentile(df['range_width'], p)))
    filters_to_test.append(('range_width_gt_p'+str(p), df['range_width'] > np.percentile(df['range_width'], p)))

# 2. Range open position
for p in [10, 20, 30, 40, 50]:
    filters_to_test.append(('range_open_lt_p'+str(p), df['range_open_pct'] < p))
    filters_to_test.append(('range_open_gt_p'+str(p), df['range_open_pct'] > 100-p))

# 3. Breakout speed
for cutoff in [5, 10, 15, 30, 60, 120]:
    filters_to_test.append(('breakout_min_lt_'+str(cutoff), df['breakout_min'] < cutoff))
    filters_to_test.append(('breakout_min_gt_'+str(cutoff), df['breakout_min'] > cutoff))

# 4. Prior day return
for cutoff in [-1, -0.5, 0, 0.5, 1]:
    filters_to_test.append(('prior_roc_gt_'+str(cutoff).replace('.','_').replace('-','n'), df['prior_roc'] > cutoff))
    filters_to_test.append(('prior_roc_lt_'+str(cutoff).replace('.','_').replace('-','n'), df['prior_roc'] < cutoff))

# 5. Prior range width
for p in [10, 25, 50, 75, 90]:
    valid = df[df['prior_range_width'] >= 0]
    if len(valid) > 0:
        thresh = np.percentile(valid['prior_range_width'], p)
        filters_to_test.append(('prior_rw_gt_p'+str(p), df['prior_range_width'] > thresh))
        filters_to_test.append(('prior_rw_lt_p'+str(p), df['prior_range_width'] < thresh))

# 6. DoW
for d in range(5):
    filters_to_test.append((f'dow_not_{d}', df['dow'] != d))

# 7. Month
for m in range(1, 13):
    filters_to_test.append((f'month_not_{m}', df['month'] != m))

# 8. EMA filters
filters_to_test.append(('ema5_bull', df['ema5_bull']))
filters_to_test.append(('ema8_bull', df['ema8_bull']))
filters_to_test.append(('ema10_bull', df['ema10_bull']))
filters_to_test.append(('ema20_bull', df['ema20_bull']))
filters_to_test.append(('c30_bull', df['c30_bull']))
filters_to_test.append(('ema5_4of5_bull', df['ema5_4of5_bull']))
filters_to_test.append(('ema10_4of5_bull', df['ema10_4of5_bull']))

# 9. First candle bullish
filters_to_test.append(('first_15m_bull', df['first_15m_bull']))
filters_to_test.append(('first_30m_bull', df['first_30m_bull']))

# Evaluate all filters
filter_results = []
for fname, fmask in filters_to_test:
    if fmask.sum() < 50: continue
    sub = df[fmask]
    sub_arr = sub['r'].values
    remain = len(sub)
    removed = len(df) - remain
    wr = (sub_arr > 0).mean() * 100
    avg = sub_arr.mean()
    tot = sub_arr.sum()
    base_wr = (arr > 0).mean() * 100
    base_avg = arr.mean()
    base_tot = arr.sum()
    
    filter_results.append({
        'filter': fname, 'trades': remain, 'removed': removed,
        'wr': round(wr, 1), 'avg_r': round(avg, 3), 'total_r': round(tot, 1),
        'wr_delta': round(wr - base_wr, 1),
        'avg_delta': round(avg - base_avg, 3),
        'total_delta': round(tot - base_tot, 1),
        'score': round(avg * wr / 100 * remain / len(df), 4),
    })

fdf = pd.DataFrame(filter_results)
fdf = fdf.sort_values('avg_delta', ascending=False)

print(f'{"Filter":>28s} {"Trades":>6s} {"Rem":>5s} {"WR":>5s} {"AvgR":>7s} {"TotR":>7s} {"WRch":>6s} {"Avgch":>7s}')
print(f'-'*80)
for _, r in fdf.head(30).iterrows():
    print(f'{r["filter"]:>28s} {r["trades"]:>6d} {r["removed"]:>5d} {r["wr"]:>5.1f}% {r["avg_r"]:>+7.3f}R {r["total_r"]:>+8.1f}R {r["wr_delta"]:>+6.1f}% {r["avg_delta"]:>+7.3f}R')

# ─── BEST COMBINATION SEARCH ─────────────────────────────────────────
print(f'\n{"="*90}')
print(f'COMBINATION SEARCH (greedy: add best filter iteratively)')
print(f'{"="*90}')

# Start with best individual filters (all positive avg_delta)
best_indiv = fdf[fdf['avg_delta'] > 0].sort_values('avg_delta', ascending=False)['filter'].tolist()

used_mask = pd.Series([True] * len(df))
used_trades = list(best_indiv[:5]) if len(best_indiv) > 0 else []

print(f'Greedy adding filters that improve avg R:')
current_mask = pd.Series([True] * len(df))
current_trades = df[current_mask]
current_arr = current_trades['r'].values
print(f'  Base: {len(current_trades)} trades, WR={(current_arr>0).mean()*100:.1f}%, avg={current_arr.mean():+.3f}R, tot={current_arr.sum():+.1f}R')

for i in range(15):
    best_avg = -999
    best_name = None
    best_mask = None
    
    for fname, fmask in filters_to_test:
        if fname in used_trades: continue
        combined = current_mask & fmask
        if combined.sum() < 50: continue
        sub = df[combined]
        sub_avg = sub['r'].mean()
        if sub_avg > best_avg:
            best_avg = sub_avg
            best_name = fname
            best_mask = fmask
    
    if best_name is None: break
    current_mask = current_mask & best_mask
    used_trades.append(best_name)
    sub = df[current_mask]
    sub_arr = sub['r'].values
    print(f'  +{best_name:>28s}: {len(sub):>4d} trades, WR={(sub_arr>0).mean()*100:>5.1f}%, avg={sub_arr.mean():>+7.3f}R, tot={sub_arr.sum():>+8.1f}R')

# ─── MANUAL BEST COMBOS ─────────────────────────────────────────────
print(f'\n{"="*90}')
print(f'BEST COMBINATIONS')
print(f'{"="*90}')

combos = [
    ('Best 2', ['ema5_4of5_bull', 'c30_bull']),
    ('EMA5+c30+DoW', ['ema5_4of5_bull', 'c30_bull', 'dow_not_0']),
    ('EMA5+EMA10', ['ema5_4of5_bull', 'ema10_4of5_bull']),
    ('All EMAs', ['ema5_4of5_bull', 'ema10_4of5_bull', 'c30_bull']),
    ('EMA+Range', ['ema5_4of5_bull', 'range_width_gt_p20']),
    ('EMA+Range+DoW', ['ema5_4of5_bull', 'range_width_gt_p20', 'dow_not_0']),
    ('EMA+Breakout', ['ema5_4of5_bull', 'breakout_min_lt_30']),
    ('EMA+PriorROC', ['ema5_4of5_bull', 'prior_roc_gt_0']),
]

for cname, flist in combos:
    mask = pd.Series([True] * len(df))
    for fname in flist:
        for fn2, fmask in filters_to_test:
            if fn2 == fname:
                mask = mask & fmask
                break
    if mask.sum() < 20: continue
    sub = df[mask]
    sub_arr = sub['r'].values
    print(f'{cname:>20s}: T={len(sub):>4d} WR={(sub_arr>0).mean()*100:>5.1f}% avg={sub_arr.mean():>+7.3f}R tot={sub_arr.sum():>+8.1f}R')

print(f'\nDone. {time.time()-t0:.1f}s')
