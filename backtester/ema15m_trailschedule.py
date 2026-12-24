"""
15min EMA reversal — with 21-min trailing stop schedule.
Entry: first bearish 15min candle closing above 10EMA, long above candle high.
Stop: candle low. TP: 1/1.5/2/2.5R.
Stop mgmt: every 21min, reduce risk: 0.7R → 0.5R → 0.2R → breakeven.
Only one trade at a time. Exit at session end.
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
        df.columns = ['time','open','high','low','close','volume']
        df['time'] = pd.to_datetime(df['time']).dt.tz_localize(None)
        dfs.append(df)
data = pd.concat(dfs, ignore_index=True).sort_values('time').reset_index(drop=True)

# Add JST and session labels
data['jst'] = data['time'] + timedelta(hours=9)
data['jst_min'] = data['jst'].dt.hour * 60 + data['jst'].dt.minute
data['jst_date'] = data['jst'].dt.date
data['sd'] = data['jst_date'].astype(str)
data.loc[data['jst'].dt.hour < 7, 'sd'] = (data['jst_date'] - timedelta(days=1)).astype(str)

print(f'Loaded {len(data)} 1min rows ({__import__("time").time()-t0:.1f}s)', flush=True)

# Globally resample to 15min for signal detection
ohlc15 = data.set_index('time').resample('15min').agg(
    open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')
).dropna()

# 10 EMA on 15min
closes15 = ohlc15['close'].values.astype(float)
k10 = 2 / (10 + 1)
ema10 = np.zeros(len(closes15))
ema10[0] = closes15[0]
for i in range(1, len(closes15)):
    ema10[i] = closes15[i] * k10 + ema10[i-1] * (1 - k10)

ohlc15['ema10'] = ema10
ohlc15['is_bearish'] = ohlc15['close'] < ohlc15['open']
ohlc15['above_ema'] = ohlc15['close'] > ema10

# ─── TRADE LOOP ────────────────────────────────────────────────────
# Process chronologically, session by session, 1 trade at a time
# We'll iterate through the 1-min data in order

trades = []
in_trade = False
trade_data = {}  # current trade state

# We need to scan 15-min bars for triggers, then track on 1-min
# Convert 15-min data to a lookup by bar end time
trigger_candidates = []  # list of (bar_end_time, candle_high, candle_low, R)

# First pass: find all trigger candles
times15 = ohlc15.index.values
highs15 = ohlc15['high'].values.astype(float)
lows15 = ohlc15['low'].values.astype(float)
bearish = ohlc15['is_bearish'].values
above_ema = ohlc15['above_ema'].values

# Track EMA cross and trigger state using JST hours for time filter
jst15 = pd.to_datetime(times15) + timedelta(hours=9)
jst_hrs15 = jst15.hour + jst15.minute / 60

in_uptrend = False     # price above 10 EMA?
trigger_found = False  # already found a bearish candle for this cross?
for idx in range(1, len(ohlc15)):
    # Track EMA state
    if not in_uptrend and above_ema[idx]:
        in_uptrend = True           # fresh bullish cross
        trigger_found = False
    elif in_uptrend and not above_ema[idx]:
        in_uptrend = False           # back below EMA, reset everything
    
    if in_uptrend and not trigger_found and bearish[idx] and above_ema[idx]:
        # First bearish candle above EMA after a bullish cross
        # Only take triggers during active hours (from 09:00 JST)
        if jst_hrs15[idx] >= 9:
            trigger_candidates.append({
                'time': times15[idx],
                'high': highs15[idx],
                'low': lows15[idx],
                'R': highs15[idx] - lows15[idx],
            })
        trigger_found = True  # mark found regardless — only one per cross

print(f'Found {len(trigger_candidates)} trigger candles', flush=True)

# Second pass: simulate on 1-min data
# Group 1-min data by session for efficient processing
trigger_idx = 0
n_triggers = len(trigger_candidates)

# Schedule: stop risk levels at each 21-min interval
# At +0min: stop at L (risk = -1.0R)
# At +21min: stop at entry - 0.7R (risk = -0.7R)  → L + 0.3*R
# At +42min: stop at entry - 0.5R (risk = -0.5R)  → L + 0.5*R
# At +63min: stop at entry - 0.2R (risk = -0.2R)  → L + 0.8*R
# At +84min: stop at entry (risk = 0)              → L + 1.0*R
# stop_level = entry - current_risk * R = (L + R) - risk * R = L + (1 - risk) * R
# So: at risk=0.7: stop = L + 0.3*R, etc.

schedule = [(0, 1.0), (21, 0.7), (42, 0.5), (63, 0.2), (84, 0.0)]

for sd_id, grp in data.groupby('sd', sort=False):
    grp = grp.sort_values('time')
    # Check if any trigger falls within this session's data range
    session_start = grp['time'].iloc[0]
    session_end = grp['time'].iloc[-1]
    
    # Find triggers that are in or before this session
    while trigger_idx < n_triggers and trigger_candidates[trigger_idx]['time'] < session_start:
        trigger_idx += 1
    
    if in_trade:
        # Continue tracking existing trade through this session's 1-min data
        for _, row in grp.iterrows():
            t = row['time']
            h = row['high']
            l = row['low']
            
            # Check stop only (TP will be applied in post-processing)
            if l <= trade_data['current_stop']:
                trade_data['exit_price'] = trade_data['current_stop']
                trade_data['pnl_r'] = (trade_data['current_stop'] - trade_data['entry_price']) / trade_data['R']
                trade_data['max_r'] = max(trade_data['max_r'], trade_data['pnl_r'])
                trade_data['stopped'] = True
                trades.append(trade_data)
                in_trade = False
                break
            
            # Update trailing stop schedule + track max excursion
            mins_since_entry = (t - trade_data['entry_time']).total_seconds() / 60
            for sched_i in range(len(schedule) - 1):
                if schedule[sched_i][0] <= mins_since_entry < schedule[sched_i+1][0]:
                    risk = schedule[sched_i][1]
                    new_stop = trade_data['L'] + (1 - risk) * trade_data['R']
                    if new_stop > trade_data['current_stop']:
                        trade_data['current_stop'] = new_stop
                    break
                elif mins_since_entry >= schedule[-1][0]:
                    # After 84 min, breakeven
                    new_stop = trade_data['entry_price']
                    if new_stop > trade_data['current_stop']:
                        trade_data['current_stop'] = new_stop
                    break
            
            # Update max favorable excursion
            peak_r = (h - trade_data['entry_price']) / trade_data['R']
            trade_data['max_r'] = max(trade_data['max_r'], peak_r)
        
        # If still in trade at session end, close
        if in_trade:
            trade_data['exit_price'] = row['close']
            trade_data['pnl_r'] = (row['close'] - trade_data['entry_price']) / trade_data['R']
            trade_data['max_r'] = max(trade_data['max_r'], trade_data['pnl_r'])
            trades.append(trade_data)
            in_trade = False
    
    if not in_trade:
        # Check for new triggers starting in this session
        while trigger_idx < n_triggers:
            tc = trigger_candidates[trigger_idx]
            # The trigger candle's end time
            tc_end = tc['time']
            
            # The breakout must happen after the candle's end time
            breakout_data = grp[grp['time'] > tc_end]
            if len(breakout_data) == 0:
                break  # breakout not in this session, try next
            
            entry_row = None
            for _, row in breakout_data.iterrows():
                if row['high'] >= tc['high']:
                    entry_row = row
                    break
            
            if entry_row is not None:
                R_val = tc['R']
                if R_val > 0:
                    in_trade = True
                    trade_data = {
                        'trigger_time': tc_end,
                        'entry_time': entry_row['time'],
                        'entry_price': tc['high'],
                        'L': tc['low'],
                        'R': R_val,
                        'current_stop': tc['low'],
                        'max_r': 0.0,
                        'stopped': False,
                        'exit_price': None,
                        'pnl_r': None,
                        'sd': sd_id,
                    }
                trigger_idx += 1
                break
            else:
                trigger_idx += 1  # try next trigger

# ─── RESULTS ──────────────────────────────────────────────────────
df = pd.DataFrame(trades)
print(f'Total trades simulated: {len(df)}', flush=True)
print(f'Avg R (pts): {df["R"].mean():.0f}', flush=True)

def simulate_with_schedule(df, target_r):
    """Simulate with given TP target, respecting the 21-min stop schedule."""
    pnls = []
    for _, t in df.iterrows():
        R_val = t['R']
        entry = t['entry_price']
        L = t['L']
        entry_time = t['entry_time']
        max_r = 0.0
        pnl = None
        
        # We need to replay the 1-min data to apply both TP and the scheduled stops
        # But we already tracked max_r and pnl with no TP — need to re-run
        # For efficiency, let's track pnl with TP applied
        
        # Actually, we have max_r from the simulation but need to apply TP
        # If max_r >= target_r, the TP would have been hit
        if t['max_r'] >= target_r:
            pnl = target_r
        else:
            pnl = t['pnl_r']
        pnls.append(pnl)
    return np.array(pnls)

# Actually, the above is wrong because with the 21-min schedule, the TP could be hit
# at a different time than the max_r peak. The max_r is the REAL peak (without TP).
# A TP at target_r would close the trade when price first hits that level.
# Since we track max_r as the highest peak, if max_r >= target_r, then at some
# point price reached target_r, so the TP would have been hit.
# But the PnL might be different if the TP was hit but then the stop also would have
# been hit later. With TP, the trade closes at the TP level, so the final PnL = target_r.
# This is correct as long as the TP level was reached before the stop.
# With the 21-min schedule, the stop moves up over time. So the TP could be hit at
# any time. If max_r >= target_r, it means price reached that level at some point.
# The only question: was the TP hit BEFORE the stop? If max_r >= target_r, then at
# the time price reached max_r, the stop was at some level. The TP would have been
# triggered at that point.
# Actually, this isn't quite right. max_r is the peak level reached. If max_r >= target_r,
# it means the price reached that level. But the TP would trigger at target_r, not max_r.
# And we don't know if the TP was hit before or after the stop was triggered.
#
# Hmm, but the max_r tracking already accounts for the stop schedule because we
# track it bar by bar. If price reached 2.5R at bar X, and the stop was hit at bar Y > X,
# then max_r >= 2.5R at bar X, and the TP at 2.5R would have been hit before the stop.
#
# Wait, but the max_r tracking in the simulation above DOES account for the schedule
# correctly because it checks bar by bar. But the simulate_with_schedule function
# I wrote doesn't re-simulate — it just checks max_r >= target_r.
#
# Let me think about this more carefully. The simulation loop above processes bar by
# bar, updating the stop every 21 min. The max_r tracks the peak R reached. If at
# any bar the price reached target_r, the TP would trigger. Since we have the bar-by-bar
# data, max_r correctly captures whether target_r was ever reached.
#
# So simulate_with_schedule as written IS correct. If max_r >= target_r, then price
# reached target_r at some bar before any subsequent stop hit. So pnl = target_r. ✓

print(f'\n{"="*100}')
print(f'RESULTS — 21-min trailing stop schedule + TP targets')
print(f'{"="*100}')

for target in [1.0, 1.5, 2.0, 2.5]:
    pnls = simulate_with_schedule(df, target)
    wr = (pnls > 0).sum() / len(pnls) * 100
    wins = pnls[pnls > 0]
    losses = pnls[pnls <= 0]
    print(f'\nTP = {target:.1f}R:')
    print(f'  Trades: {len(pnls)}  |  WR: {wr:.1f}%  |  Avg: {pnls.mean():+.3f}R  |  Total: {pnls.sum():+.1f}R')
    print(f'  Avg win: {wins.mean():+.3f}R  |  Avg loss: {losses.mean():+.3f}R' if len(wins) > 0 and len(losses) > 0 else '')
    print(f'  Stopped: {df["stopped"].sum()}/{len(df)} ({df["stopped"].mean()*100:.1f}%)')

# Year by year at best target
print(f'\n  Year-by-year (TP=1.5R):')
for target in [1.5]:
    pnls = simulate_with_schedule(df, target)
    df2 = df.copy()
    df2['pnl'] = pnls
    df2['yr'] = [s[:4] for s in df2['sd']]
    for yr, g in df2.groupby('yr'):
        w = (g['pnl'] > 0).sum() / len(g) * 100
        print(f'  {yr:>5s}: {len(g):>4d} trades, WR={w:>5.1f}%, Avg={g["pnl"].mean():>+7.3f}R, Total={g["pnl"].sum():>+8.1f}R')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
