"""
Fair Value Gap (FVG) backtest — bullish & bearish, all timeframes, all hours.
3-candle sequence (all bullish/bearish), gap = candle1.high < candle3.low (bullish).
Entry: limit at candle1.high. Stop: candle1.low. Target: candle3.high.
Find the most accurate session hour.
"""
import pandas as pd, numpy as np, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
t0 = __import__('time').time()

# Load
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

# ─── BUILD CANDLE DATA FOR EACH TIMEFRAME ───────────────────────────
timeframes = {
    '5m': '5min',
    '15m': '15min',
    '30m': '30min',
    '1h': '1h',
}

candle_data = {}
for tflabel, freq in timeframes.items():
    key = data['jst'].dt.floor(freq)
    agg = data.groupby(['session_date', key], as_index=False).agg(
        jst_min=('jst_min','first'), jst_min_fe=('jst_min_fe','first'),
        open=('open','first'), high=('high','max'),
        low=('low','min'), close=('close','last'),
    )
    agg = agg.sort_values(['session_date', 'jst_min_fe']).reset_index(drop=True)
    candle_data[tflabel] = agg
    print(f'{tflabel}: {len(agg):,} candles', flush=True)

# ─── FVG DETECTION & BACKTEST ───────────────────────────────────────
# For each timeframe, scan all 3-candle sequences.
# If FVG found, simulate limit order at candle_1 high/low with stop/target.

results = []

for tf in ['5m', '15m', '30m', '1h']:
    candles = candle_data[tf]
    all_sds = candles['session_date'].unique()
    
    for sd in all_sds:
        sub = candles[candles['session_date'] == sd].sort_values('jst_min_fe')
        if len(sub) < 5: continue
        opens = sub['open'].values.astype(float)
        highs = sub['high'].values.astype(float)
        lows = sub['low'].values.astype(float)
        closes = sub['close'].values.astype(float)
        jst = sub['jst_min_fe'].values.astype(float)
        n = len(closes)
        
        for i in range(n - 3):
            c1o, c1h, c1l, c1c = opens[i], highs[i], lows[i], closes[i]
            c2o, c2h, c2l, c2c = opens[i+1], highs[i+1], lows[i+1], closes[i+1]
            c3o, c3h, c3l, c3c = opens[i+2], highs[i+2], lows[i+2], closes[i+2]
            c3_time = jst[i+2]
            
            session_hour = int(c3_time // 60) % 24
            
            # Bullish FVG: all 3 bullish, candle1.high < candle3.low
            if c1c > c1o and c2c > c2o and c3c > c3o and c1h < c3l:
                entry_px = c1h
                stop_px = c1l
                target_px = c3h
                direction = 1  # long
                
                risk = entry_px - stop_px
                reward = target_px - entry_px
                rr = reward / risk if risk > 0 else 0
                
                if risk < 0.01 or rr < 0.5: continue  # skip degenerate
                
                # Look forward from candle 3: does price hit entry, stop, or nothing?
                forward = sub.iloc[i+3:]
                f_high = forward['high'].values.astype(float)
                f_low = forward['low'].values.astype(float)
                f_close = forward['close'].values.astype(float)
                f_jst = forward['jst_min_fe'].values.astype(float)
                f_n = len(f_high)
                
                if f_n == 0: continue
                
                # Check: does price hit our entry (limit buy)?
                # Entry is at stop_px level for... no, entry is at c1h (the gap fill)
                # We're placing a LIMIT BUY at c1h (price must come DOWN to c1h)
                # After reaching c1h, we then look for target (c3h) or stop (c1l)
                
                # First, find if/when price reaches entry (c1h from above)
                hit_entry = np.where(f_low <= entry_px)[0]
                
                if len(hit_entry) == 0:
                    continue  # never filled
                    
                entry_idx = int(hit_entry[0])
                # Entry fills at entry_px (limit order)
                
                # After entry, look for stop (c1l) or target (c3h)
                post_entry_h = f_high[entry_idx:]
                post_entry_l = f_low[entry_idx:]
                post_entry_c = f_close[entry_idx:]
                post_entry_n = len(post_entry_h)
                
                exit_idx = post_entry_n - 1
                exit_reason = 'close'
                
                si = np.where(post_entry_l <= stop_px)[0]
                if len(si) > 0 and si[0] < exit_idx:
                    exit_idx = si[0]; exit_reason = 'stop'
                
                ti = np.where(post_entry_h >= target_px)[0]
                if len(ti) > 0 and ti[0] < exit_idx:
                    exit_idx = ti[0]; exit_reason = 'target'
                
                if exit_reason == 'target':
                    win = 1
                    pnl_pct = (target_px - entry_px) / entry_px * 100
                elif exit_reason == 'stop':
                    win = 0
                    pnl_pct = (stop_px - entry_px) / entry_px * 100
                else:
                    xp = post_entry_c[min(exit_idx, post_entry_n-1)]
                    pnl_pct = (xp - entry_px) / entry_px * 100
                    win = 1 if pnl_pct > 0 else 0
                
                results.append({
                    'tf': tf, 'dir': 'long', 'session_hour': session_hour,
                    'sd': sd, 'rr': round(rr, 2), 'win': win,
                    'pnl_pct': round(pnl_pct, 3), 'reason': exit_reason,
                })
            
            # Bearish FVG: all 3 bearish, candle1.low > candle3.high
            if c1c < c1o and c2c < c2o and c3c < c3o and c1l > c3h:
                entry_px = c1l
                stop_px = c1h
                target_px = c3l
                direction = -1  # short
                
                risk = stop_px - entry_px
                reward = entry_px - target_px
                rr = reward / risk if risk > 0 else 0
                
                if risk < 0.01 or rr < 0.5: continue
                
                forward = sub.iloc[i+3:]
                f_high = forward['high'].values.astype(float)
                f_low = forward['low'].values.astype(float)
                f_close = forward['close'].values.astype(float)
                f_n = len(f_high)
                
                if f_n == 0: continue
                
                # LIMIT SELL at c1l (price must come UP to c1l)
                hit_entry = np.where(f_high >= entry_px)[0]
                
                if len(hit_entry) == 0: continue
                entry_idx = int(hit_entry[0])
                
                post_entry_h = f_high[entry_idx:]
                post_entry_l = f_low[entry_idx:]
                post_entry_c = f_close[entry_idx:]
                post_entry_n = len(post_entry_h)
                
                exit_idx = post_entry_n - 1; exit_reason = 'close'
                
                si = np.where(post_entry_h >= stop_px)[0]
                if len(si) > 0 and si[0] < exit_idx:
                    exit_idx = si[0]; exit_reason = 'stop'
                
                ti = np.where(post_entry_l <= target_px)[0]
                if len(ti) > 0 and ti[0] < exit_idx:
                    exit_idx = ti[0]; exit_reason = 'target'
                
                if exit_reason == 'target':
                    win = 1
                    pnl_pct = (entry_px - target_px) / entry_px * 100
                elif exit_reason == 'stop':
                    win = 0
                    pnl_pct = (entry_px - stop_px) / entry_px * 100
                else:
                    xp = post_entry_c[min(exit_idx, post_entry_n-1)]
                    pnl_pct = (entry_px - xp) / entry_px * 100
                    win = 1 if pnl_pct > 0 else 0
                
                results.append({
                    'tf': tf, 'dir': 'short', 'session_hour': session_hour,
                    'sd': sd, 'rr': round(rr, 2), 'win': win,
                    'pnl_pct': round(pnl_pct, 3), 'reason': exit_reason,
                })

dfr = pd.DataFrame(results)
print(f'\nTotal FVG trades: {len(dfr)}', flush=True)

# ─── REPORT ──────────────────────────────────────────────────────────
if len(dfr) > 0:
    print(f'\n{"="*110}')
    print(f'TOP 20 — BEST SESSION HOUR × TIMEFRAME (by total R%)')
    print(f'{"="*110}')
    
    # Compute PnL in %R for each group
    grp = dfr.groupby(['tf', 'dir', 'session_hour']).agg(
        trades=('win','count'),
        wins=('win','sum'),
        avg_rr=('rr','mean'),
        avg_pnl=('pnl_pct','mean'),
        total_pnl=('pnl_pct','sum'),
    ).reset_index()
    grp['wr'] = grp['wins'] / grp['trades'] * 100
    # Score = WR * avg_pnl * trades (weighted quality)
    grp['score'] = grp['wr'] * grp['avg_pnl'] * np.sqrt(grp['trades']) / 100
    grp = grp[grp['trades'] > 50].sort_values('total_pnl', ascending=False)
    
    for i, (_, r) in enumerate(grp.head(20).iterrows()):
        hr = int(r['session_hour'])
        print(f'{i+1:>3d} {r["tf"]:>4s} {r["dir"]:>6s} H{hr:>2d}:00 '
              f'T={r["trades"]:>4d} WR={r["wr"]:>5.1f}% avgRR={r["avg_rr"]:>5.2f}:1 '
              f'avgPnl={r["avg_pnl"]:>+7.3f}% tot={r["total_pnl"]:>+9.1f}%')

    print(f'\n{"="*110}')
    print(f'TOP 10 — BEST SESSION HOUR × TIMEFRAME (by WR, >50 trades)')
    print(f'{"="*110}')
    wr_grp = grp.sort_values('wr', ascending=False).head(10)
    for i, (_, r) in enumerate(wr_grp.iterrows()):
        hr = int(r['session_hour'])
        print(f'{i+1:>3d} {r["tf"]:>4s} {r["dir"]:>6s} H{hr:>2d}:00 '
              f'T={r["trades"]:>4d} WR={r["wr"]:>5.1f}% avgRR={r["avg_rr"]:>5.2f}:1 '
              f'avgPnl={r["avg_pnl"]:>+7.3f}% tot={r["total_pnl"]:>+9.1f}%')

    print(f'\n{"="*110}')
    print(f'BEST SESSION HOUR (aggregated across timeframes)')
    print(f'{"="*110}')
    hr_grp = dfr.groupby('session_hour').agg(
        trades=('win','count'), wins=('win','sum'),
        avg_pnl=('pnl_pct','mean'), total_pnl=('pnl_pct','sum'),
    ).reset_index()
    hr_grp['wr'] = hr_grp['wins'] / hr_grp['trades'] * 100
    hr_grp = hr_grp[hr_grp['trades'] > 100].sort_values('total_pnl', ascending=False)
    for _, r in hr_grp.head(15).iterrows():
        print(f'  H{int(r["session_hour"]):>2d}:00: T={int(r["trades"]):>5d} WR={r["wr"]:>5.1f}% '
              f'avg={r["avg_pnl"]:>+7.3f}% tot={r["total_pnl"]:>+9.1f}%')

    print(f'\nDone. {__import__("time").time()-t0:.1f}s')
else:
    print('No FVG trades found.')
