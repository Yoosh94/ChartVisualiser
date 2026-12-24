"""
Deep-dive on the best config: 08:00-11:00 range, EMA5_3of5, profit_2.0pct+sl_3pct
Full year-by-year, side-by-side, trade book export.
"""
import pandas as pd, numpy as np, time, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')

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
c15['ema5'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=5, adjust=False).mean())

print(f'{len(c15):,} 15m candles', flush=True)

# ─── CONFIG ──────────────────────────────────────────────────────────
RS, RD = 480, 180  # 08:00-11:00
RE = RS + RD  # 660 = 11:00
EMA_P = 5
LONG_K = 3  # 3of5
SHORT_K = 5
EXIT_NAME = 'profit_2.0pct+sl_3pct'
PROFIT_PCT, STOP_PCT = 2.0, 3

# Session data
session_data = {}
for sd, grp in data.groupby('session_date'):
    session_data[sd] = grp.sort_values('jst_min_fe').reset_index(drop=True)
all_sds = sorted(session_data.keys())

def make_exit_fn(profit_pct, stop_pct):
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

long_exit_fn = make_exit_fn(PROFIT_PCT, STOP_PCT)
short_exit_fn = make_short_exit_fn()

# ─── BUILD TRADES ────────────────────────────────────────────────────
trades_list = []

for sd in all_sds:
    sc_data = session_data[sd]
    jst = sc_data['jst_min'].values.astype(float)
    jst_fe = sc_data['jst_min_fe'].values.astype(float)
    opens = sc_data['open'].values.astype(float)
    highs = sc_data['high'].values.astype(float)
    lows = sc_data['low'].values.astype(float)
    closes = sc_data['close'].values.astype(float)
    n_all = len(closes)
    
    # Range
    mask = (jst >= RS) & (jst < RE)
    idxs = np.where(mask)[0]
    if len(idxs) < 3: continue
    rh = highs[idxs].max()
    rl = lows[idxs].min()
    
    # Post-range 15m candles for EMA
    c15sd = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    post15 = c15sd[c15sd['jst_min_fe'] >= RE].head(5)
    if len(post15) < 5: continue
    
    entry_ep = float(post15['close'].iloc[-1])
    entry_time = float(post15['jst_min_fe'].iloc[-1])
    
    entry_mask = jst_fe >= entry_time
    entry_idxs = np.where(entry_mask)[0]
    if len(entry_idxs) < 2: continue
    entry_idx = entry_idxs[0]
    post_start = entry_idx + 1
    if post_start >= n_all - 1: continue
    
    # Use the 1m close at entry time as actual entry price
    actual_ep = closes[entry_idx]
    
    # Breakout checks
    long_brk = np.where((highs > rh) & (jst_fe >= RE))[0]
    short_brk = np.where((lows < rl) & (jst_fe >= RE))[0]
    
    # EMA checks
    vals_close = post15['close'].values
    vals_ema = post15['ema5'].values
    short_ema_ok = (vals_close < vals_ema).sum() >= SHORT_K
    long_ema_ok = (vals_close > vals_ema).sum() >= LONG_K
    
    # c30 for short
    c30_start, c30_end = RE, RE + 30
    c30_mask = (jst >= c30_start) & (jst < c30_end)
    c30_idxs = np.where(c30_mask)[0]
    short_c30 = len(c30_idxs) >= 10 and closes[c30_idxs[-1]] < closes[c30_idxs[0]]
    
    has_long = len(long_brk) > 0 and long_ema_ok
    has_short = len(short_brk) > 0 and short_ema_ok and short_c30
    
    if not has_long and not has_short:
        continue
    
    # Determine direction (first trigger by entry time = same for both since EMA check at same time)
    # But breakout might have happened earlier. The "first trigger" is determined by
    # which breakout happened first (if both breakouts occur).
    entry_time_val = entry_time  # same for both
    
    # For timing comparison, we need which breakout happened FIRST
    long_brk_first = long_brk[0] if has_long else n_all + 1
    short_brk_first = short_brk[0] if has_short else n_all + 1
    
    if has_long and has_short:
        # Compare breakout times
        take_long = long_brk_first < short_brk_first
    elif has_long:
        take_long = True
    else:
        take_long = False
    
    direction = 'long' if take_long else 'short'
    
    # Simulate trade
    n_post = n_all - post_start
    if n_post < 2: continue
    
    if direction == 'long':
        _, reason, xp = long_exit_fn(actual_ep, n_post,
            closes[post_start:], highs[post_start:], lows[post_start:], jst_fe[post_start:])
        pnl = (xp - actual_ep) / actual_ep * 100
    else:
        _, reason, xp = short_exit_fn(actual_ep, n_post,
            closes[post_start:], highs[post_start:], lows[post_start:], jst_fe[post_start:])
        pnl = (actual_ep - xp) / actual_ep * 100
    
    # Entry time string
    entry_dt = pd.Timestamp(sd) + timedelta(minutes=int(entry_time_val))
    
    trades_list.append({
        'date': sd, 'direction': direction, 'entry_time': entry_dt,
        'entry_price': round(actual_ep, 2), 'exit_price': round(xp, 2),
        'pnl_r': round(pnl, 3), 'exit_reason': reason,
        'year': int(str(sd)[:4]),
    })

trades = pd.DataFrame(trades_list)
arr = trades['pnl_r'].values
ct = len(arr)

print(f'\n{"="*70}')
print(f'BEST CONFIG: 08:00-11:00 range, EMA5_3of5, profit_2.0pct+sl_3pct')
print(f'{"="*70}')
print(f'Total trades: {ct}')
print(f'Long trades:  {(trades["direction"]=="long").sum()}')
print(f'Short trades: {(trades["direction"]=="short").sum()}')
print(f'WR: {(arr>0).mean()*100:.1f}%')
print(f'Avg R: {arr.mean():+.3f}R')
print(f'Total R: {arr.sum():+.1f}R')
cum = np.cumsum(arr)
dd = cum - np.maximum.accumulate(cum)
print(f'Max DD: {dd.min():+.1f}R')

print(f'\nExit reason breakdown:')
for reason, grp in trades.groupby('exit_reason'):
    garr = grp['pnl_r'].values
    print(f'  {reason:<10s}: T={len(grp):>4d} WR={(garr>0).mean()*100:>5.1f}% avg={garr.mean():>+7.3f}R')

print(f'\nYear-by-year:')
all_positive = True
for yr, grp in trades.groupby('year'):
    garr = grp['pnl_r'].values
    tot = garr.sum()
    if tot <= 0: all_positive = False
    print(f'  {yr}: T={len(grp):>4d} L={(grp["direction"]=="long").sum():>3d} S={(grp["direction"]=="short").sum():>3d} '
          f'WR={(garr>0).mean()*100:>5.1f}% avg={garr.mean():>+7.3f}R tot={tot:>+8.1f}R')
print(f'Every year positive: {all_positive}')

print(f'\nMax consecutive wins: ...')
arr_bool = (arr > 0).astype(int)
# consecutive wins
maxcw = max_cc = 1
cc = 1
for i in range(1, len(arr_bool)):
    if arr_bool[i] == 1 and arr_bool[i-1] == 1:
        cc += 1
        maxcw = max(maxcw, cc)
    else:
        cc = 1
cc = 1
for i in range(1, len(arr_bool)):
    if arr_bool[i] == 0 and arr_bool[i-1] == 0:
        cc += 1
        max_cc = max(max_cc, cc)
    else:
        cc = 1
print(f'  Max consecutive wins: {maxcw}')
print(f'  Max consecutive losses: {max_cc}')

# ─── SIDE-BY-SIDE: OLD (inflated) vs NEW (correct) ──────────────────
print(f'\n{"="*70}')
print(f'SIDE-BY-SIDE: Old (look-ahead) vs New (correct timing)')
print(f'{"="*70}')
print(f'{"Metric":>20s} {"Old (breakout entry)":>20s} {"New (EMA confirm entry)":>20s}')
# Old: combined_v2 results had ~930 trades, ~67.5% WR, ~+407R, ~+0.47R avg
print(f'{"Trades":>20s} {"930":>20s} {str(ct):>20s}')
print(f'{"WR":>20s} {"67.5%":>20s} f"{(arr>0).mean()*100:.1f}%":>20s')
print(f'{"Avg R":>20s} {"+0.466R":>20s} f"{arr.mean():+.3f}R":>20s')
print(f'{"Total R":>20s} {"+407.4R":>20s} f"{arr.sum():+.1f}R":>20s')
print(f'{"Max DD":>20s} {"-8.5R":>20s} f"{dd.min():+.1f}R":>20s')

# ─── SAVE ────────────────────────────────────────────────────────────
trades.to_csv(OUT / 'final_strategy_trades.csv', index=False)
print(f'\nSaved: final_strategy_trades.csv ({len(trades)} trades)')

# Quick summary
summary = {
    'config': f'08:00-11:00 range, EMA5_{LONG_K}of5, {EXIT_NAME}',
    'long_exit': EXIT_NAME,
    'short_exit': 'sl_3pct + time_06',
    'trades': ct,
    'long': int((trades['direction']=='long').sum()),
    'short': int((trades['direction']=='short').sum()),
    'wr': f'{(arr>0).mean()*100:.1f}%',
    'avg_r': f'{arr.mean():+.3f}R',
    'total_r': f'{arr.sum():+.1f}R',
    'max_dd': f'{dd.min():+.1f}R',
    'every_year': 'Yes' if all_positive else 'No',
}
pd.DataFrame([summary]).to_csv(OUT / 'final_strategy_summary.csv', index=False)
print(f'Saved: final_strategy_summary.csv')

print(f'\nDone. {time.time()-t0:.1f}s')
