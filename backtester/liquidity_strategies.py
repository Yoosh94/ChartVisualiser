"""
Strategy 1: Gap-up long — open > yesterday high, retrace to liquidity, 10EMA entry
Strategy 2: Short reversal — open within range, break above high, reversal below EMA
Strategy 3: Long reversal — open within range, break below low, reversal above EMA

3-min candles, 10 EMA, no look-ahead. Tested on 2020-2026 JP225.
"""
import pandas as pd, numpy as np, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
t0 = __import__('time').time()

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
data['jst_date'] = data['jst'].dt.date
data['sd'] = data['jst_date'].astype(object)
data.loc[data['jst'].dt.hour < 7, 'sd'] = data['jst_date'] - timedelta(days=1)

print(f'Data: {len(data)} rows, {data["sd"].nunique()} sessions ({__import__("time").time()-t0:.1f}s)', flush=True)

# ─── BUILD DAILY CANDLES ────────────────────────────────────────────
daily = data.groupby('sd').agg(
    open=('open','first'), high=('high','max'), low=('low','min'),
    close=('close','last'),
).reset_index()
daily['mid'] = (daily['high'] + daily['low']) / 2
daily['bullish'] = daily['close'] > daily['open']
print(f'Daily candles: {len(daily)}', flush=True)

# ─── BUILD 3-MIN CANDLES + 10 EMA PER SESSION ──────────────────────
def compute_ema(values, n=10):
    k = 2 / (n + 1)
    ema = np.zeros(len(values))
    ema[0] = values[0]
    for i in range(1, len(values)):
        ema[i] = values[i] * k + ema[i-1] * (1 - k)
    return ema

session_data = {}
for sd_id, grp in data.groupby('sd', sort=False):
    grp = grp.sort_values('jst_min')
    # Resample to 3-min
    grp3 = grp.set_index('time').resample('3min').agg(
        open=('open','first'), high=('high','max'),
        low=('low','min'), close=('close','last')
    ).dropna()
    if len(grp3) < 15: continue
    times = grp3.index.values
    opens = grp3['open'].values.astype(float)
    highs = grp3['high'].values.astype(float)
    lows = grp3['low'].values.astype(float)
    closes = grp3['close'].values.astype(float)
    ema10 = compute_ema(closes, 10)
    jst_times = pd.to_datetime(times) + timedelta(hours=9)
    jst_hours = jst_times.hour + jst_times.minute / 60
    session_data[sd_id] = (opens, highs, lows, closes, ema10, jst_hours, times)

print(f'3-min sessions: {len(session_data)} ({__import__("time").time()-t0:.1f}s)', flush=True)

# ─── CONSTANTS ──────────────────────────────────────────────────────
# Targets in R multiples
TARGETS_R = [1.0, 2.0, 3.0, 4.0, 5.0]
TARGETS_LABELS = [f'1:{int(r)}' for r in TARGETS_R]
TOTAL_LABELS = TARGETS_LABELS + ['session_close']
N_TGTS = len(TARGETS_R)

# ─── STRATEGY 1: GAP UP LONG ────────────────────────────────────────
def strategy_1(sd_id):
    """Gap-up long. Returns list of trade outcomes, one per target config."""
    if sd_id not in session_data: return []
    sd_idx = daily['sd'].tolist().index(sd_id)
    if sd_idx == 0: return []
    
    today = daily.iloc[sd_idx]
    yest = daily.iloc[sd_idx - 1]
    
    # Gap condition: open above yesterday's high
    if today['open'] <= yest['high']:
        return []
    
    opens, highs, lows, closes, ema10, jst_hours, times = session_data[sd_id]
    n = len(closes)
    
    # Liquidity levels
    levels = [yest['high']]
    if yest['bullish']:
        levels.append(yest['close'])
    else:
        levels.append(yest['open'])
    level_min = min(levels)
    
    # State machine
    retraced = False
    ema_crossed = False
    trigger_idx = -1
    entry_level = None
    stop_price = None
    sess_low = float('inf')
    
    for i in range(n):
        sess_low = min(sess_low, lows[i])
        
        # Check retracement to any liquidity level
        if not retraced:
            for lvl in levels:
                if lows[i] <= lvl:
                    retraced = True
                    break
            if not retraced:
                continue
        
        if not ema_crossed:
            if closes[i] > ema10[i]:
                ema_crossed = True
            else:
                continue
        
        # ema_crossed = True at this point
        # Wait for first bearish candle with close > 10 EMA
        if trigger_idx < 0:
            if closes[i] < opens[i] and closes[i] > ema10[i]:
                trigger_idx = i
                entry_level = highs[i]
                stop_price = sess_low
                break
    
    if trigger_idx < 0 or stop_price is None or entry_level is None:
        return []
    
    entry_price = entry_level
    R = entry_price - stop_price
    if R <= 0: return []
    
    # Scan forward for breakout (next candles after trigger)
    results = []
    for j in range(trigger_idx + 1, n):
        if highs[j] >= entry_level:
            entry_fill = entry_price  # filled at limit
            entry_hour = jst_hours[trigger_idx]
            pe_h, pe_l, pe_c = highs[j:], lows[j:], closes[j:]
            pe_n = len(pe_h)
            
            # Test all targets
            for ti, tgt_r in enumerate(TARGETS_R):
                tgt_price = entry_fill + tgt_r * R
                
                # Exit logic
                xi = pe_n - 1; reason = 'close'
                si = np.where(pe_l <= stop_price)[0]
                if len(si) > 0 and si[0] < xi: xi = si[0]; reason = 'stop'
                ti_idx = np.where(pe_h >= tgt_price)[0]
                if len(ti_idx) > 0 and ti_idx[0] < xi: xi = ti_idx[0]; reason = 'target'
                
                if reason == 'target':
                    pnl = tgt_r
                elif reason == 'stop':
                    pnl = -1.0
                else:
                    exit_px = pe_c[min(xi, pe_n-1)]
                    pnl = (exit_px - entry_fill) / R
                
                results.append({
                    'strat': 1, 'tg': tgt_r, 'sd': sd_id,
                    'entry_hour': entry_hour, 'pnl': round(pnl, 3), 'reason': reason,
                })
            
            # Session close exit
            exit_px = closes[-1]
            pnl = (exit_px - entry_fill) / R
            results.append({
                'strat': 1, 'tg': -1, 'sd': sd_id,
                'entry_hour': entry_hour, 'pnl': round(pnl, 3), 'reason': 'close',
            })
            break
    
    return results

# ─── STRATEGY 2: SHORT REVERSAL (break above high → reversal) ──────
def strategy_2(sd_id):
    """Break above yesterday's high, expecting reversal. Short."""
    if sd_id not in session_data: return []
    sd_idx = daily['sd'].tolist().index(sd_id)
    if sd_idx == 0: return []
    
    today = daily.iloc[sd_idx]
    yest = daily.iloc[sd_idx - 1]
    
    # Must open within yesterday's range
    if not (yest['low'] < today['open'] < yest['high']):
        return []
    
    opens, highs, lows, closes, ema10, jst_hours, times = session_data[sd_id]
    n = len(closes)
    
    breakout_occurred = False
    below_ema = False
    trigger_idx = -1
    entry_level = None
    stop_price = None
    sess_high = -float('inf')
    
    for i in range(n):
        sess_high = max(sess_high, highs[i])
        
        # Check breakout above yesterday's high
        if not breakout_occurred:
            if highs[i] > yest['high']:
                breakout_occurred = True
            else:
                continue
        
        # After breakout, check for close below 10 EMA
        if not below_ema:
            if closes[i] < ema10[i]:
                below_ema = True
            else:
                continue
        
        # Find first bullish candle with close < 10 EMA
        if trigger_idx < 0:
            if closes[i] > opens[i] and closes[i] < ema10[i]:
                trigger_idx = i
                entry_level = lows[i]
                stop_price = sess_high
                break
    
    if trigger_idx < 0 or stop_price is None or entry_level is None:
        return []
    
    R = stop_price - entry_level
    if R <= 0: return []
    
    results = []
    for j in range(trigger_idx + 1, n):
        if lows[j] <= entry_level:
            entry_fill = entry_level
            entry_hour = jst_hours[trigger_idx]
            pe_h, pe_l, pe_c = highs[j:], lows[j:], closes[j:]
            pe_n = len(pe_h)
            
            for ti, tgt_r in enumerate(TARGETS_R):
                tgt_price = entry_fill - tgt_r * R
                
                xi = pe_n - 1; reason = 'close'
                si = np.where(pe_h >= stop_price)[0]
                if len(si) > 0 and si[0] < xi: xi = si[0]; reason = 'stop'
                ti_idx = np.where(pe_l <= tgt_price)[0]
                if len(ti_idx) > 0 and ti_idx[0] < xi: xi = ti_idx[0]; reason = 'target'
                
                if reason == 'target':
                    pnl = tgt_r
                elif reason == 'stop':
                    pnl = -1.0
                else:
                    exit_px = pe_c[min(xi, pe_n-1)]
                    pnl = (entry_fill - exit_px) / R
                
                results.append({
                    'strat': 2, 'tg': tgt_r, 'sd': sd_id,
                    'entry_hour': entry_hour, 'pnl': round(pnl, 3), 'reason': reason,
                })
            
            exit_px = closes[-1]
            pnl = (entry_fill - exit_px) / R
            results.append({
                'strat': 2, 'tg': -1, 'sd': sd_id,
                'entry_hour': entry_hour, 'pnl': round(pnl, 3), 'reason': 'close',
            })
            break
    
    return results

# ─── STRATEGY 3: LONG REVERSAL (break below low → reversal) ────────
def strategy_3(sd_id):
    """Break below yesterday's low, expecting reversal. Long."""
    if sd_id not in session_data: return []
    sd_idx = daily['sd'].tolist().index(sd_id)
    if sd_idx == 0: return []
    
    today = daily.iloc[sd_idx]
    yest = daily.iloc[sd_idx - 1]
    
    if not (yest['low'] < today['open'] < yest['high']):
        return []
    
    opens, highs, lows, closes, ema10, jst_hours, times = session_data[sd_id]
    n = len(closes)
    
    breakdown = False
    above_ema = False
    trigger_idx = -1
    entry_level = None
    stop_price = None
    sess_low = float('inf')
    
    for i in range(n):
        sess_low = min(sess_low, lows[i])
        
        if not breakdown:
            if lows[i] < yest['low']:
                breakdown = True
            else:
                continue
        
        if not above_ema:
            if closes[i] > ema10[i]:
                above_ema = True
            else:
                continue
        
        # First bearish candle with close > 10 EMA
        if trigger_idx < 0:
            if closes[i] < opens[i] and closes[i] > ema10[i]:
                trigger_idx = i
                entry_level = highs[i]
                stop_price = sess_low
                break
    
    if trigger_idx < 0 or stop_price is None or entry_level is None:
        return []
    
    R = entry_level - stop_price
    if R <= 0: return []
    
    results = []
    for j in range(trigger_idx + 1, n):
        if highs[j] >= entry_level:
            entry_fill = entry_level
            entry_hour = jst_hours[trigger_idx]
            pe_h, pe_l, pe_c = highs[j:], lows[j:], closes[j:]
            pe_n = len(pe_h)
            
            for ti, tgt_r in enumerate(TARGETS_R):
                tgt_price = entry_fill + tgt_r * R
                
                xi = pe_n - 1; reason = 'close'
                si = np.where(pe_l <= stop_price)[0]
                if len(si) > 0 and si[0] < xi: xi = si[0]; reason = 'stop'
                ti_idx = np.where(pe_h >= tgt_price)[0]
                if len(ti_idx) > 0 and ti_idx[0] < xi: xi = ti_idx[0]; reason = 'target'
                
                if reason == 'target':
                    pnl = tgt_r
                elif reason == 'stop':
                    pnl = -1.0
                else:
                    exit_px = pe_c[min(xi, pe_n-1)]
                    pnl = (exit_px - entry_fill) / R
                
                results.append({
                    'strat': 3, 'tg': tgt_r, 'sd': sd_id,
                    'entry_hour': entry_hour, 'pnl': round(pnl, 3), 'reason': reason,
                })
            
            exit_px = closes[-1]
            pnl = (exit_px - entry_fill) / R
            results.append({
                'strat': 3, 'tg': -1, 'sd': sd_id,
                'entry_hour': entry_hour, 'pnl': round(pnl, 3), 'reason': 'close',
            })
            break
    
    return results

# ─── MAIN LOOP ──────────────────────────────────────────────────────
all_results = []
sds = daily['sd'].values
total = len(sds)

for idx, sd_id in enumerate(sds):
    r1 = strategy_1(sd_id)
    r2 = strategy_2(sd_id)
    r3 = strategy_3(sd_id)
    all_results.extend(r1 + r2 + r3)
    
    if (idx + 1) % 200 == 0:
        print(f'  {idx+1}/{total} sessions... ({__import__("time").time()-t0:.1f}s)', flush=True)

print(f'Trades collected: {len(all_results)} ({__import__("time").time()-t0:.1f}s)', flush=True)

if len(all_results) == 0:
    print('No trades found!')
    exit()

df = pd.DataFrame(all_results)
strat_names = {1: 'S1 GapUpLong', 2: 'S2 HighBreakShort', 3: 'S3 LowBreakLong'}

# ─── REPORT: BEST TARGET PER STRATEGY ───────────────────────────────
print(f'\n{"="*110}')
print(f'BEST TARGET PER STRATEGY')
print(f'{"="*110}')
for sid in [1, 2, 3]:
    sub = df[df['strat'] == sid]
    print(f'\n  {strat_names[sid]}: {sub["sd"].nunique()} trade days, {len(sub)} total rows')
    
    # Group by target
    tg_grp = sub.groupby('tg').agg(
        trades=('pnl','count'), wins=('pnl', lambda x: (x > 0).sum()),
        totalR=('pnl','sum'), avgR=('pnl','mean'),
    ).reset_index()
    tg_grp['wr'] = tg_grp['wins'] / tg_grp['trades'] * 100
    tg_grp['avgR'] = tg_grp['avgR'].round(3)
    tg_grp['totalR'] = tg_grp['totalR'].round(1)
    
    tg_grp = tg_grp.sort_values('totalR', ascending=False)
    for _, r in tg_grp.iterrows():
        tg_label = 'close' if r['tg'] < 0 else f'{r["tg"]:.1f}R'
        print(f'    {tg_label:>10s}: T={int(r["trades"]):>4d} WR={r["wr"]:>5.1f}% avg={r["avgR"]:>+7.3f}R tot={r["totalR"]:>+8.1f}R')

# ─── REPORT: ENTRY HOUR DISTRIBUTION ────────────────────────────────
print(f'\n{"="*110}')
print(f'ENTRY HOUR DISTRIBUTION (JST) — best target per strategy')
print(f'{"="*110}')
for sid in [1, 2, 3]:
    sub = df[(df['strat'] == sid) & (df['tg'] >= 0)]
    if len(sub) == 0: continue
    # Find best target
    tg_grp = sub.groupby('tg').agg(totalR=('pnl','sum'))
    best_tg = tg_grp['totalR'].idxmax()
    best_label = f'{best_tg:.1f}R'
    
    best = sub[sub['tg'] == best_tg]
    
    print(f'\n  {strat_names[sid]} — Best target: {best_label}')
    print(f'  {"Hour":>6s}  {"Trades":>6s}  {"WR":>5s}  {"avgR":>7s}  {"totalR":>8s}')
    print(f'  {"-"*6}  {"-"*6}  {"-"*5}  {"-"*7}  {"-"*8}')
    
    hr_grp = best.groupby(best['entry_hour'].astype(int)).agg(
        trades=('pnl','count'), wins=('pnl', lambda x: (x > 0).sum()),
        totalR=('pnl','sum'), avgR=('pnl','mean'),
    ).reset_index()
    hr_grp['wr'] = hr_grp['wins'] / hr_grp['trades'] * 100
    
    for _, r in hr_grp.sort_values('entry_hour').iterrows():
        print(f'  H{int(r["entry_hour"]):>2d}:00  {int(r["trades"]):>6d}  {r["wr"]:>4.1f}%  {r["avgR"]:>+6.3f}R  {r["totalR"]:>+8.1f}R')

# ─── REPORT: EXIT REASON DISTRIBUTION ───────────────────────────────
print(f'\n{"="*110}')
print(f'EXIT REASON DISTRIBUTION — best target per strategy')
print(f'{"="*110}')
for sid in [1, 2, 3]:
    sub = df[(df['strat'] == sid) & (df['tg'] >= 0)]
    if len(sub) == 0: continue
    tg_grp = sub.groupby('tg').agg(totalR=('pnl','sum'))
    best_tg = tg_grp['totalR'].idxmax()
    
    best = sub[sub['tg'] == best_tg]
    
    print(f'\n  {strat_names[sid]} (target={best_tg:.1f}R):')
    for reason in ['target', 'stop', 'close']:
        rsub = best[best['reason'] == reason]
        if len(rsub) == 0: continue
        print(f'    {reason:>10s}: {len(rsub):>4d} trades  '
              f'WR={(rsub["pnl"]>0).sum()/len(rsub)*100:>5.1f}%  '
              f'avg={rsub["pnl"].mean():>+7.3f}R  tot={rsub["pnl"].sum():>+8.1f}R')

# ─── COMBINED: ALL STRATEGIES TOGETHER ──────────────────────────────
print(f'\n{"="*110}')
print(f'COMBINED — All strategies (include session close)')
print(f'{"="*110}')

for tg_val in [1.0, 2.0, 3.0, 4.0, 5.0]:
    tg_label = f'1:{int(tg_val)}'
    best = df[df['tg'] == tg_val]
    if len(best) == 0: continue
    best_total = best['pnl'].sum()
    wr = (best['pnl'] > 0).sum() / len(best) * 100
    print(f'\n  Target = {tg_label:<10s}  T={len(best):>4d}  WR={wr:>5.1f}%  '
          f'avg={best["pnl"].mean():>+7.3f}R  tot={best_total:>+8.1f}R')

    # By strategy
    for sid in [1, 2, 3]:
        ssub = best[best['strat'] == sid]
        if len(ssub) > 0:
            print(f'    {strat_names[sid]}: T={len(ssub):>4d} '
                  f'WR={(ssub["pnl"]>0).sum()/len(ssub)*100:>5.1f}% '
                  f'tot={ssub["pnl"].sum():>+8.1f}R')

    # By entry hour
    hr_grp = best.groupby(best['entry_hour'].astype(int)).agg(
        trades=('pnl','count'), wins=('pnl', lambda x: (x > 0).sum()),
        totalR=('pnl','sum'), avgR=('pnl','mean'),
    ).reset_index()
    hr_grp['wr'] = hr_grp['wins'] / hr_grp['trades'] * 100
    hr_grp = hr_grp[hr_grp['trades'] >= 10].sort_values('totalR', ascending=False)
    if len(hr_grp) > 0:
        print(f'    Best hours (>10 trades):')
        for _, r in hr_grp.head(5).iterrows():
            print(f'      H{int(r["entry_hour"]):>2d}:00  T={int(r["trades"]):>4d} WR={r["wr"]:>5.1f}% avg={r["avgR"]:>+7.3f}R tot={r["totalR"]:>+8.1f}R')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
