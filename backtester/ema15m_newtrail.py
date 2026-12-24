"""
15min EMA reversal — trailing stop schedule with wider initial stop:
First 21 min gives breathing room at -2.0R, then tightens to candle low.
21-min intervals thereafter.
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
opens15 = ohlc15['open'].values.astype(float)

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
            # Calculate bearish candle range %
            c_pct = (highs15[idx] - lows15[idx]) / lows15[idx] * 100
            # Did it touch 10 EMA?
            touched_ema = lows15[idx] <= ema10[idx]
            ema_at_candle = ema10[idx]
            trigger_candidates.append({
                'time': times15[idx], 'high': highs15[idx], 'low': lows15[idx],
                'open': opens15[idx], 'close': closes15[idx],
                'R': highs15[idx] - lows15[idx],
                'trigger_hr': jst_hrs15[idx],
                'candle_pct': c_pct,
                'touched_ema': touched_ema,
                'ema_val': ema_at_candle,
            })
        trigger_found = True

print(f'Found {len(trigger_candidates)} trigger candles', flush=True)

# Trailing stop schedule.
# R is scaled so -0.7R = candle low.
# -1.0R initial (below candle low, breathing room) → -0.7R at 21m (candle low) →
# → -0.5R → -0.2R → 0 → +0.5 → ... → +4.5R
schedule = [
    (0, -1.0), (21, -0.7), (42, -0.5), (63, -0.2), (84, 0.0),
    (105, +0.5), (126, +1.0), (147, +1.5), (168, +2.0),
    (189, +2.5), (210, +3.0), (231, +3.5), (252, +4.0), (273, +4.5),
]

TP_R = 3.5  # 5x original candle range (R_scaled = R_orig / 0.7)

# Simulate
trades = []
trigger_idx = 0
n_triggers = len(trigger_candidates)
in_trade = False
trade_data = {}

for sd_id, grp in data.groupby('sd', sort=False):
    grp = grp.sort_values('time')
    if len(grp) == 0: continue
    session_start = grp['time'].iloc[0]

    while trigger_idx < n_triggers and trigger_candidates[trigger_idx]['time'] < session_start:
        trigger_idx += 1

    if in_trade:
        grp_trade = grp[grp['time'] >= trade_data['entry_time']]
        for _, row in grp_trade.iterrows():
            t = row['time']; h = row['high']; l = row['low']
            # Check max hold (7 calendar days)
            if (t - trade_data['entry_time']).total_seconds() >= 7 * 24 * 3600:
                trade_data['exit_price'] = row['close']
                trade_data['exit_time'] = t
                trade_data['pnl_r'] = (row['close'] - trade_data['entry_price']) / trade_data['R']
                trade_data['max_r'] = max(trade_data['max_r'], trade_data['pnl_r'])
                trade_data['stopped'] = False; trade_data['expired'] = True
                trades.append(trade_data); in_trade = False; break
            # Check stop
            if l <= trade_data['current_stop']:
                trade_data['exit_price'] = trade_data['current_stop']
                trade_data['exit_time'] = t
                trade_data['pnl_r'] = (trade_data['current_stop'] - trade_data['entry_price']) / trade_data['R']
                trade_data['max_r'] = max(trade_data['max_r'], trade_data['pnl_r'])
                trade_data['stopped'] = True; trade_data['expired'] = False
                trades.append(trade_data); in_trade = False; break

            # Update trailing stop schedule
            mins = (t - trade_data['entry_time']).total_seconds() / 60
            new_stop = trade_data['current_stop']
            for si in range(len(schedule) - 1):
                if schedule[si][0] <= mins < schedule[si + 1][0]:
                    candidate = trade_data['entry_price'] + schedule[si][1] * trade_data['R']
                    if candidate > new_stop:
                        new_stop = candidate
                    break
                elif mins >= schedule[-1][0]:
                    candidate = trade_data['entry_price'] + schedule[-1][1] * trade_data['R']
                    if candidate > new_stop:
                        new_stop = candidate
                    break
            trade_data['current_stop'] = new_stop

            pr = (h - trade_data['entry_price']) / trade_data['R']
            trade_data['max_r'] = max(trade_data['max_r'], pr)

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
                entry_time = entry_row['time']
                # Scale R so that -0.7R_scaled = candle_low = high - low_orig
                R_scaled = tc['R'] / 0.7
                trade_data = {
                    'trigger_time': tc['time'],
                    'entry_time': entry_time,
                    'entry_price': tc['high'],
                    'L': tc['low'],
                    'R': R_scaled,
                    'current_stop': tc['high'] + schedule[0][1] * R_scaled,
                    'max_r': 0.0, 'stopped': False, 'expired': False,
                    'exit_price': None, 'pnl_r': None, 'exit_time': None,
                    'sd': sd_id, 'trigger_hr': tc['trigger_hr'],
                    'candle_pct': tc['candle_pct'],
                    'touched_ema': tc['touched_ema'],
                    'ema_val': tc['ema_val'],
                    'low_to_ema': tc['low'] - tc['ema_val'],
                    'entry_to_ema': tc['high'] - tc['ema_val'],
                    'tc_open': tc['open'],
                    'tc_close': tc['close'],
                    'tc_high': tc['high'],
                    'tc_low': tc['low'],
                }
                remaining = grp[grp['time'] > entry_time]
                for _, r2 in remaining.iterrows():
                    h = r2['high']; l = r2['low']; t = r2['time']
                    if (t - entry_time).total_seconds() >= 7 * 24 * 3600:
                        trade_data['exit_price'] = r2['close']
                        trade_data['exit_time'] = t
                        trade_data['pnl_r'] = (r2['close'] - trade_data['entry_price']) / trade_data['R']
                        trade_data['max_r'] = max(trade_data['max_r'], trade_data['pnl_r'])
                        trade_data['stopped'] = False; trade_data['expired'] = True
                        trades.append(trade_data); in_trade = False; break
                    if l <= trade_data['current_stop']:
                        trade_data['exit_price'] = trade_data['current_stop']
                        trade_data['exit_time'] = t
                        trade_data['pnl_r'] = (trade_data['current_stop'] - trade_data['entry_price']) / trade_data['R']
                        trade_data['max_r'] = max(trade_data['max_r'], trade_data['pnl_r'])
                        trade_data['stopped'] = True; trade_data['expired'] = False
                        trades.append(trade_data); in_trade = False; break
                    mins = (t - entry_time).total_seconds() / 60
                    new_stop = trade_data['current_stop']
                    for si in range(len(schedule) - 1):
                        if schedule[si][0] <= mins < schedule[si + 1][0]:
                            candidate = trade_data['entry_price'] + schedule[si][1] * trade_data['R']
                            if candidate > new_stop: new_stop = candidate
                            break
                        elif mins >= schedule[-1][0]:
                            candidate = trade_data['entry_price'] + schedule[-1][1] * trade_data['R']
                            if candidate > new_stop: new_stop = candidate
                            break
                    trade_data['current_stop'] = new_stop
                    pr = (h - trade_data['entry_price']) / trade_data['R']
                    trade_data['max_r'] = max(trade_data['max_r'], pr)
            trigger_idx += 1
            if in_trade: break

df = pd.DataFrame(trades)
print(f'Total trades: {len(df)}', flush=True)

# Apply TP=5R logic
df['tp_hit'] = df['max_r'] >= TP_R
df['pnl_5r'] = np.where(df['tp_hit'], TP_R, df['pnl_r'])

# Day of week
df['entry_time'] = pd.to_datetime(df['entry_time'])
df['exit_time'] = pd.to_datetime(df['exit_time'])
df['entry_dow'] = (df['entry_time'] + timedelta(hours=9)).dt.dayofweek  # Mon=0
df['exit_dow'] = (df['exit_time'] + timedelta(hours=9)).dt.dayofweek
dow_names = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun']

# ─── TERMINAL RESULTS ──────────────────────────────────────────
print(f'\n{"="*95}')
print(f' TRAILING STOP SCHEDULE (21-min intervals) + TP=5R')
print(f' {"="*95}')
print(f' Schedule: ', end='')
for i, (m, lvl) in enumerate(schedule):
    end = ' -> ' if i < len(schedule) - 1 else '\n'
    print(f'{lvl:+.1f}R@>{m:>3d}m', end=end)
print(f' TP: {TP_R}R')
print(f' Trades: {len(df)}')

total_r = df['pnl_5r'].sum()
wr = (df['pnl_5r'] > 0).sum() / len(df) * 100
avg_r = df['pnl_5r'].mean()
wins = df[df['pnl_5r'] > 0]['pnl_5r']
losses = df[df['pnl_5r'] <= 0]['pnl_5r']
avg_win = wins.mean() if len(wins) > 0 else 0
avg_loss = losses.mean() if len(losses) > 0 else 0
stopped = df['stopped'].sum()
tp_hit = df['tp_hit'].sum()
expired = df['expired'].sum()

print(f' WR: {wr:.1f}%   Avg: {avg_r:+.3f}R   Total: {total_r:+.1f}R')
print(f' Avg win: {avg_win:+.3f}R   Avg loss: {avg_loss:+.3f}R')
print(f' Stopped: {stopped} ({stopped/len(df)*100:.1f}%)')
print(f' TP hit:  {tp_hit} ({tp_hit/len(df)*100:.1f}%)')
print(f' Expired (max hold): {expired} ({expired/len(df)*100:.1f}%)')

print(f'\n Year-by-year:')
df['yr'] = [s[:4] for s in df['sd']]
for yr, g in df.groupby('yr'):
    gt = g['pnl_5r'].sum()
    gw = (g['pnl_5r'] > 0).sum() / len(g) * 100
    gm = g['pnl_5r'].mean()
    print(f'  {yr}: {len(g):>4d} trades, WR={gw:>5.1f}%, Avg={gm:>+7.3f}R, Total={gt:>+8.1f}R')

print(f'\n By touched_ema:')
for val in [True, False]:
    sub = df[df['touched_ema'] == val]
    if len(sub) == 0: continue
    print(f'  touched_ema={val}: {len(sub):>4d} trades, WR={(sub["pnl_5r"]>0).sum()/len(sub)*100:>5.1f}%, Total={sub["pnl_5r"].sum():>+8.1f}R, Avg={sub["pnl_5r"].mean():>+7.3f}R')

print(f'\n By candle % quartiles:')
df['pct_q'] = pd.qcut(df['candle_pct'], 4, labels=['Q1(small)', 'Q2', 'Q3', 'Q4(large)'])
for label, sub in df.groupby('pct_q', sort=False):
    print(f'  {label}: {len(sub):>4d} trades, WR={(sub["pnl_5r"]>0).sum()/len(sub)*100:>5.1f}%, Total={sub["pnl_5r"].sum():>+8.1f}R')

print(f'\n By hour (PnL @ 5R):')
df['hr_int'] = df['trigger_hr'].astype(int)
for hr, sub in sorted(df.groupby('hr_int')):
    print(f'  hr {hr:>2d}: {len(sub):>4d} trades, WR={(sub["pnl_5r"]>0).sum()/len(sub)*100:>5.1f}%, Total={sub["pnl_5r"].sum():>+8.1f}R')

print(f'\n By entry day of week:')
for d in range(7):
    sub = df[df['entry_dow'] == d]
    if len(sub) == 0: continue
    mt = (sub['exit_time'] - sub['entry_time']).dt.total_seconds() / 60
    print(f'  {dow_names[d]:>3s}: {len(sub):>4d} trades, WR={(sub["pnl_5r"]>0).sum()/len(sub)*100:>5.1f}%, Avg={sub["pnl_5r"].mean():>+7.3f}R, med_hold={mt.median():.0f}m')

print(f'\n Hold time distribution (all trades):')
df['mins_in_trade'] = (df['exit_time'] - df['entry_time']).dt.total_seconds() / 60
df['hold_days'] = df['mins_in_trade'] / (24 * 60)
for lbl, bins in [('<1h', 60), ('1-6h', (60, 360)), ('6-24h', (360, 1440)), ('1-3d', (1440, 4320)), ('3-7d', (4320, 7*24*60))]:
    if isinstance(bins, tuple):
        sub = df[(df['mins_in_trade'] >= bins[0]) & (df['mins_in_trade'] < bins[1])]
    else:
        sub = df[df['mins_in_trade'] < bins]
    print(f'  {lbl:>5s}: {len(sub):>4d} trades, WR={(sub["pnl_5r"]>0).sum()/len(sub)*100:>5.1f}%, Avg={sub["pnl_5r"].mean():>+7.3f}R')

# ─── EXIT TIME ANALYSIS ───────────────────────────────────────
df['exit_jst'] = df['exit_time'] + timedelta(hours=9)

# Bin pnl_5r to nearest 0.5R for clean grouping
df['pnl_bin'] = df['pnl_5r'].round(1)

print(f'\n{"="*95}')
print(f' EXIT TIME DISTRIBUTION BY PNL LEVEL')
print(f'{"="*95}')
for pnl_val in sorted(df['pnl_bin'].unique()):
    sub = df[df['pnl_bin'] == pnl_val]
    mt = sub['mins_in_trade']
    ej = sub['exit_jst'].dt.hour + sub['exit_jst'].dt.minute / 60
    entry_hr = sub['trigger_hr']
    wr = (sub['pnl_5r'] > 0).sum() / len(sub) * 100
    stopped_cnt = sub['stopped'].sum()
    print(f'\n PnL={pnl_val:+.1f}R ({len(sub):>4d} trades, WR={wr:.0f}%):')
    print(f'   Entry hour:  {entry_hr.mean():.1f} avg [{entry_hr.min():.0f}-{entry_hr.max():.0f}]')
    print(f'   Exit JST:    {ej.mean():.1f}h avg [{ej.min():.1f}-{ej.max():.1f}]')
    print(f'   Mins held:   {mt.median():.0f} median [{mt.min():.0f}-{mt.max():.0f}]')
    print(f'   Stopped:     {stopped_cnt}/{len(sub)} ({stopped_cnt/len(sub)*100:.0f}%)')

# ─── MINUTES-TO-EXIT BY RAW PNL_R STOP LEVEL ─────────────────
print(f'\n{"="*95}')
print(f' MINUTES-TO-EXIT BY STOP LEVEL (pnl_r, stops only)')
print(f'{"="*95}')
df_stopped = df[df['stopped'] == True].copy()
df_stopped['pnl_r_bin'] = df_stopped['pnl_r'].round(1)
for pnl_val in sorted(df_stopped['pnl_r_bin'].unique()):
    sub = df_stopped[df_stopped['pnl_r_bin'] == pnl_val]
    mt = sub['mins_in_trade']
    print(f'  pnl_r={pnl_val:+.1f}R: {len(sub):>4d} trades | median={mt.median():.0f}m, mean={mt.mean():.0f}m | [{mt.min():.0f}-{mt.max():.0f}]m')

# ─── SUMMARY TABLE ────────────────────────────────────────────
print(f'\n{"="*95}')
print(f' HOW TRADES EXIT (TP=5R override applied)')
print(f'{"="*95}')
print(f'  {"Exit type":<20s} {"Count":>6s} {"% of all":>9s} {"Avg hold":>9s} {"Avg PnL":>8s}')
never_5 = df[df['stopped'] & ~df['tp_hit']]
print(f'  {"Stopped <5R":<20s} {len(never_5):>6d} {len(never_5)/len(df)*100:>8.1f}% {never_5["mins_in_trade"].median():>7.0f}m {never_5["pnl_5r"].mean():>+7.1f}R')
hit_5 = df[df['stopped'] & df['tp_hit']]
print(f'  {"Stopped after 5R+":<20s} {len(hit_5):>6d} {len(hit_5)/len(df)*100:>8.1f}% {hit_5["mins_in_trade"].median():>7.0f}m {hit_5["pnl_5r"].mean():>+7.1f}R')
exp_5 = df[df['expired'] & df['tp_hit']]
print(f'  {"Expired @ 5R+":<20s} {len(exp_5):>6d} {len(exp_5)/len(df)*100:>8.1f}% {exp_5["mins_in_trade"].median():>7.0f}m {exp_5["pnl_5r"].mean():>+7.1f}R')
exp_under = df[df['expired'] & ~df['tp_hit']]
print(f'  {"Expired <5R":<20s} {len(exp_under):>6d} {len(exp_under)/len(df)*100:>8.1f}% {exp_under["mins_in_trade"].median():>7.0f}m {exp_under["pnl_5r"].mean():>+7.1f}R')

print(f'\n{"="*95}')
print(f' MINUTES IN TRADE BY ENTRY HOUR (all trades)')
print(f'{"="*95}')
df['hr_int'] = df['trigger_hr'].astype(int)
for hr, sub in sorted(df.groupby('hr_int')):
    mt = sub['mins_in_trade']
    exit_hr = sub['exit_jst'].dt.hour + sub['exit_jst'].dt.minute / 60
    print(f'  Entry {hr:>2d}:00 | {len(sub):>4d} trades | held {mt.median():>4.0f}m med | exit ~{exit_hr.mean():.1f}h JST avg')

# ─── EXPORT TO CSV ────────────────────────────────────────────
out_cols = [
    'sd', 'trigger_time', 'entry_time', 'trigger_hr',
    'entry_price', 'L', 'R',
    'candle_pct', 'touched_ema', 'ema_val', 'low_to_ema', 'entry_to_ema',
    'tc_open', 'tc_close', 'tc_high', 'tc_low',
    'exit_price', 'exit_time', 'pnl_r', 'max_r', 'pnl_5r',
    'stopped', 'expired', 'tp_hit',
    'entry_dow', 'mins_in_trade', 'hold_days',
]
exp = df[out_cols].copy()
exp['entry_dow_name'] = exp['entry_dow'].map({i:n for i,n in enumerate(dow_names)})
exp['trigger_time'] = exp['trigger_time'].astype(str)
exp['entry_time'] = exp['entry_time'].astype(str)
exp['exit_time'] = exp['exit_time'].astype(str)
exp['max_r'] = exp['max_r'].round(2)
exp['pnl_r'] = exp['pnl_r'].round(2)
exp['pnl_5r'] = exp['pnl_5r'].round(2)
exp['candle_pct'] = exp['candle_pct'].round(4)
exp['ema_val'] = exp['ema_val'].round(2)
exp['low_to_ema'] = exp['low_to_ema'].round(2)
exp['entry_to_ema'] = exp['entry_to_ema'].round(2)
exp['mins_in_trade'] = exp['mins_in_trade'].round(1)
exp['hold_days'] = exp['hold_days'].round(2)
exp.sort_values('trigger_time', inplace=True)
csv_path = Path(r'C:\personalDev\ChartVisualiser\backtester\tradebook_trailschedule_5R.csv')
exp.to_csv(csv_path, index=False)
print(f'\n Trade book exported: {csv_path}')
print(f'Total time: {__import__("time").time()-t0:.1f}s')
