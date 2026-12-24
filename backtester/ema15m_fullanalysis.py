"""
15min EMA reversal — 21-min trailing stop schedule.
Test TP=1..5R, then analyze losses by hour/direction to find improvements.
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
        df['time'] = pd.to_datetime(df['time']).dt.tz_localize(None)
        dfs.append(df)
data = pd.concat(dfs, ignore_index=True).sort_values('time').reset_index(drop=True)

data['jst'] = data['time'] + timedelta(hours=9)
data['jst_date'] = data['jst'].dt.date
data['sd'] = data['jst_date'].astype(str)
data.loc[data['jst'].dt.hour < 7, 'sd'] = (data['jst_date'] - timedelta(days=1)).astype(str)

print(f'Loaded {len(data)} rows ({__import__("time").time()-t0:.1f}s)', flush=True)

ohlc15 = data.set_index('time').resample('15min').agg(
    open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')
).dropna()

# 10 EMA
closes15 = ohlc15['close'].values.astype(float)
k10 = 2 / (10 + 1); ema10 = np.zeros(len(closes15)); ema10[0] = closes15[0]
for i in range(1, len(closes15)): ema10[i] = closes15[i] * k10 + ema10[i-1] * (1 - k10)

bearish = (ohlc15['close'] < ohlc15['open']).values
above_ema = (closes15 > ema10)
times15 = ohlc15.index.values
highs15 = ohlc15['high'].values.astype(float)
lows15 = ohlc15['low'].values.astype(float)

jst15 = pd.to_datetime(times15) + timedelta(hours=9)
jst_hrs15 = jst15.hour + jst15.minute / 60

# Find triggers
trigger_candidates = []
in_uptrend = False; trigger_found = False
for idx in range(1, len(ohlc15)):
    if not in_uptrend and above_ema[idx]:
        in_uptrend = True; trigger_found = False
    elif in_uptrend and not above_ema[idx]:
        in_uptrend = False
    if in_uptrend and not trigger_found and bearish[idx] and above_ema[idx]:
        if jst_hrs15[idx] >= 9:
            trigger_candidates.append({
                'time': times15[idx], 'high': highs15[idx], 'low': lows15[idx],
                'R': highs15[idx] - lows15[idx],
                'trigger_hr': jst_hrs15[idx],
                'is_bullish_cross': above_ema[idx] and not above_ema[idx-1],
            })
        trigger_found = True

print(f'Found {len(trigger_candidates)} trigger candles', flush=True)

# Schedule for stop management
schedule = [(0, 1.0), (21, 0.7), (42, 0.5), (63, 0.2), (84, 0.0)]

# Simulate all trades
trades = []
trigger_idx = 0
n_triggers = len(trigger_candidates)
in_trade = False
trade_data = {}

for sd_id, grp in data.groupby('sd', sort=False):
    grp = grp.sort_values('time')
    session_start = grp['time'].iloc[0]
    
    while trigger_idx < n_triggers and trigger_candidates[trigger_idx]['time'] < session_start:
        trigger_idx += 1
    
    if in_trade:
        for _, row in grp.iterrows():
            t = row['time']; h = row['high']; l = row['low']
            if l <= trade_data['current_stop']:
                trade_data['exit_price'] = trade_data['current_stop']
                trade_data['pnl_r'] = (trade_data['current_stop'] - trade_data['entry_price']) / trade_data['R']
                trade_data['max_r'] = max(trade_data['max_r'], trade_data['pnl_r'])
                trade_data['stopped'] = True
                trades.append(trade_data); in_trade = False; break
            
            mins = (t - trade_data['entry_time']).total_seconds() / 60
            for si in range(len(schedule) - 1):
                if schedule[si][0] <= mins < schedule[si+1][0]:
                    ns = trade_data['L'] + (1 - schedule[si][1]) * trade_data['R']
                    if ns > trade_data['current_stop']: trade_data['current_stop'] = ns
                    break
                elif mins >= schedule[-1][0]:
                    ns = trade_data['entry_price']
                    if ns > trade_data['current_stop']: trade_data['current_stop'] = ns
                    break
            pr = (h - trade_data['entry_price']) / trade_data['R']
            trade_data['max_r'] = max(trade_data['max_r'], pr)
        
        if in_trade:
            trade_data['exit_price'] = row['close']
            trade_data['pnl_r'] = (row['close'] - trade_data['entry_price']) / trade_data['R']
            trade_data['max_r'] = max(trade_data['max_r'], trade_data['pnl_r'])
            trades.append(trade_data); in_trade = False
    
    if not in_trade:
        while trigger_idx < n_triggers:
            tc = trigger_candidates[trigger_idx]
            bd = grp[grp['time'] > tc['time']]
            if len(bd) == 0: break
            entry_row = None
            for _, r in bd.iterrows():
                if r['high'] >= tc['high']: entry_row = r; break
            if entry_row is not None and tc['R'] > 0:
                in_trade = True
                trade_data = {
                    'trigger_time': tc['time'], 'entry_time': entry_row['time'],
                    'entry_price': tc['high'], 'L': tc['low'], 'R': tc['R'],
                    'current_stop': tc['low'], 'max_r': 0.0, 'stopped': False,
                    'exit_price': None, 'pnl_r': None, 'sd': sd_id,
                    'trigger_hr': tc['trigger_hr'],
                }
            trigger_idx += 1
            if in_trade: break

df = pd.DataFrame(trades)
print(f'Total trades: {len(df)}', flush=True)
print(f'Avg R (pts): {df["R"].mean():.0f}', flush=True)

# ─── TP TARGETS ──────────────────────────────────────────────────
def simulate(df, target_r):
    return np.where(df['max_r'].values >= target_r, target_r, df['pnl_r'].values)

print(f'\n{"="*100}')
print(f'ALL TARGETS — 21-min trailing stop')
print(f'{"="*100}')
print(f'{"TP":>5s} {"Trades":>6s} {"WR":>6s} {"AvgR":>7s} {"TotalR":>8s} {"AvgWin":>7s} {"AvgLoss":>7s}')
for target in [1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0]:
    pnls = simulate(df, target)
    wr = (pnls > 0).sum() / len(pnls) * 100
    wins = pnls[pnls > 0]; losses = pnls[pnls <= 0]
    aw = wins.mean() if len(wins) > 0 else 0
    al = losses.mean() if len(losses) > 0 else 0
    print(f'{target:>4.1f}R: {len(pnls):>6d} {wr:>5.1f}% {pnls.mean():>+7.3f}R {pnls.sum():>+8.1f}R {aw:>+7.3f}R {al:>+7.3f}R')

# ─── LOSS ANALYSIS BY HOUR ───────────────────────────────────────
print(f'\n{"="*100}')
print(f'LOSS ANALYSIS — PnL by entry hour (target 2.5R)')
print(f'{"="*100}')
pnls_25 = simulate(df, 2.5)
df['pnl_25'] = pnls_25
df['is_loss_25'] = pnls_25 <= 0

print(f'{"Hour":>5s} {"Trades":>6s} {"WR":>6s} {"TotalR":>8s} {"AvgR":>7s} {"LossRate":>8s} {"%ofAll":>6s}')
hourly = []
for hr in sorted(df['trigger_hr'].unique()):
    sub = df[df['trigger_hr'] == hr]
    pnls = sub['pnl_25']
    wr = (pnls > 0).sum() / len(pnls) * 100
    loss_rate = (pnls <= 0).sum() / len(pnls) * 100
    hourly.append({
        'hr': hr, 'n': len(sub), 'wr': wr, 'tot': pnls.sum(),
        'avg': pnls.mean(), 'loss_rate': loss_rate,
        'pct': len(sub) / len(df) * 100,
    })

hourly.sort(key=lambda x: x['tot'])
for h in hourly:
    print(f'{h["hr"]:>5.1f} {h["n"]:>6d} {h["wr"]:>5.1f}% {h["tot"]:>+8.1f}R {h["avg"]:>+7.3f}R {h["loss_rate"]:>7.1f}% {h["pct"]:>5.1f}%')

# Worst and best hours
neg_hrs = [h for h in hourly if h['tot'] < 0]
pos_hrs = [h for h in hourly if h['tot'] > 0]
neg_str = ", ".join(f"{h['hr']:.0f}:00 ({h['tot']:+.0f}R, {h['n']}t)" for h in neg_hrs)
print(f'Negative-PnL hours ({len(neg_hrs)}): {neg_str}')
hr_str = ", ".join(f"{h['hr']:.0f}:00 ({h['tot']:+.0f}R, {h['n']}t)" for h in pos_hrs[:5])
print(f'Positive-PnL hours ({len(pos_hrs)}): {hr_str}...')

# ─── FILTER OUT NEGATIVE HOURS ──────────────────────────────────
print(f'\n{"="*100}')
print(f'FILTER: remove negative-PnL hours')
print(f'{"="*100}')
neg_hr_vals = [h['hr'] for h in neg_hrs]
df_filt = df[~df['trigger_hr'].isin(neg_hr_vals)].copy()
print(f'Trades kept: {len(df_filt)} ({len(df_filt)/len(df)*100:.1f}% of {len(df)})')
print(f'{"TP":>5s} {"Trades":>6s} {"WR":>6s} {"AvgR":>7s} {"TotalR":>8s}')
for target in [1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0]:
    pnls = simulate(df_filt, target)
    print(f'{target:>4.1f}R: {len(pnls):>6d} {(pnls>0).sum()/len(pnls)*100:>5.1f}% {pnls.mean():>+7.3f}R {pnls.sum():>+8.1f}R')

# ─── YEAR BY YEAR (filtered, best target) ────────────────────────
print(f'\n  Year-by-year (filtered, TP=2.5R):')
df_filt['yr'] = [s[:4] for s in df_filt['sd']]
pnls_filt = simulate(df_filt, 2.5)
df_filt['pnl'] = pnls_filt
for yr, g in df_filt.groupby('yr'):
    w = (g['pnl'] > 0).sum() / len(g) * 100
    print(f'  {yr:>5s}: {len(g):>4d} trades, WR={w:>5.1f}%, Avg={g["pnl"].mean():>+7.3f}R, Total={g["pnl"].sum():>+8.1f}R')

# ─── DIRECTION ANALYSIS ──────────────────────────────────────────
# We only do LONGS in this strategy (bearish candle above EMA → long)
# So no direction filter to apply. But let's check if we missed shorts
# by not implementing the short side
print(f'\n{"="*100}')
print('NOTE: This strategy only takes LONGS (bearish candle above 10 EMA -> long)')
print(f'{"="*100}')

# ─── FULL TRADE LIST ────────────────────────────────────────────
print(f'\n{"="*100}')
print(f'TOP 10 BEST + WORST TRADES AT TP=2.5R')
print(f'{"="*100}')
df_sorted = df.copy()
df_sorted['pnl_25'] = simulate(df, 2.5)
df_sorted = df_sorted.sort_values('pnl_25')
print(f'Worst 5:')
for _, r in df_sorted.head(5).iterrows():
    print(f'  {r["sd"]} hr={r["trigger_hr"]:.1f} pnl={r["pnl_25"]:+.2f}R max_r={r["max_r"]:.2f}R entry={r["entry_price"]:.0f}')
print(f'Best 5:')
for _, r in df_sorted.tail(5).iterrows():
    print(f'  {r["sd"]} hr={r["trigger_hr"]:.1f} pnl={r["pnl_25"]:+.2f}R max_r={r["max_r"]:.2f}R entry={r["entry_price"]:.0f}')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
