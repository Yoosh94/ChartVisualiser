"""
Mean reversion on 15-min with 1h 50 EMA trend filter.
Long: price below 10 EMA → bullish candle closes above 10 EMA → break high.
Short: price above 10 EMA → bearish candle closes below 10 EMA → break low.
Only trade in direction of 1h 50 EMA.
"""
import pandas as pd, numpy as np, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')

DATA = Path(__file__).parent / 'public' / 'data' / 'JP225_DUKA'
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
print(f'Loaded {len(data)} rows ({__import__("time").time()-t0:.1f}s)', flush=True)

# ─── 1h data + 50 EMA ───────────────────────────────────────
ohlc1h = data.set_index('time').resample('1h').agg(
    open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')
).dropna()
closes1h = ohlc1h['close'].values.astype(float)
k50 = 2 / (50 + 1); ema50 = np.zeros(len(closes1h)); ema50[0] = closes1h[0]
for i in range(1, len(closes1h)): ema50[i] = closes1h[i] * k50 + ema50[i-1] * (1 - k50)

def get_1h_trend(time_utc):
    """Return 1 if PREVIOUS 1h close above 1h 50 EMA (no look-ahead), -1 if below."""
    prev_hour = (time_utc - timedelta(hours=1)).replace(minute=0, second=0, microsecond=0)
    idx = ohlc1h.index.get_indexer([prev_hour], method='ffill')
    if idx[0] < 0: return 0
    return 1 if closes1h[idx[0]] > ema50[idx[0]] else -1

# ─── 15-min data + 10 EMA ────────────────────────────────────
ohlc15 = data.set_index('time').resample('15min').agg(
    open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')
).dropna()
closes15 = ohlc15['close'].values.astype(float)
k10 = 2 / (10 + 1); ema10 = np.zeros(len(closes15)); ema10[0] = closes15[0]
for i in range(1, len(closes15)): ema10[i] = closes15[i] * k10 + ema10[i-1] * (1 - k10)

# ─── Mean reversion triggers ────────────────────────────────
TREND_FILTER = True  # False to disable 1h 50 EMA filter

triggers = []
was_below = False  # was the previous candle below 10 EMA?
was_above = False  # was the previous candle above 10 EMA?

for idx in range(1, len(ohlc15)):
    c_bearish = closes15[idx] < ohlc15['open'].iloc[idx]
    c_bullish = closes15[idx] > ohlc15['open'].iloc[idx]
    c_above = closes15[idx] > ema10[idx]
    c_below = closes15[idx] < ema10[idx]
    touch_ema = ohlc15['low'].iloc[idx] <= ema10[idx] <= ohlc15['high'].iloc[idx]

    # Long trigger: was below EMA → bullish candle closes above EMA
    if was_below and c_bullish and c_above:
        t = ohlc15.index[idx]
        if get_1h_trend(t) >= 0 or not TREND_FILTER:
            c_pct = (ohlc15['high'].iloc[idx] - ohlc15['low'].iloc[idx]) / ohlc15['low'].iloc[idx] * 100
            R = ohlc15['high'].iloc[idx] - ohlc15['low'].iloc[idx]
            if R > 0:
                triggers.append({
                    'time': t, 'side': 1,
                    'high': ohlc15['high'].iloc[idx], 'low': ohlc15['low'].iloc[idx],
                    'open': ohlc15['open'].iloc[idx], 'close': closes15[idx],
                    'R': R, 'candle_pct': c_pct, 'touched_ema': touch_ema,
                    'ema_val': ema10[idx],
                })

    # Short trigger: was above EMA → bearish candle closes below EMA
    if was_above and c_bearish and c_below:
        t = ohlc15.index[idx]
        if get_1h_trend(t) <= 0 or not TREND_FILTER:
            c_pct = (ohlc15['high'].iloc[idx] - ohlc15['low'].iloc[idx]) / ohlc15['low'].iloc[idx] * 100
            R = ohlc15['high'].iloc[idx] - ohlc15['low'].iloc[idx]
            if R > 0:
                triggers.append({
                    'time': t, 'side': -1,
                    'high': ohlc15['high'].iloc[idx], 'low': ohlc15['low'].iloc[idx],
                    'open': ohlc15['open'].iloc[idx], 'close': closes15[idx],
                    'R': R, 'candle_pct': c_pct, 'touched_ema': touch_ema,
                    'ema_val': ema10[idx],
                })

    was_below = c_below
    was_above = c_above

triggers.sort(key=lambda x: x['time'])
print(f'Found {len(triggers)} triggers (longs={sum(1 for t in triggers if t["side"]==1)} shorts={sum(1 for t in triggers if t["side"]==-1)})', flush=True)

# ─── Schedules ───────────────────────────────────────────────
# R_scaled = R / 0.7 so -0.7R_scaled = candle low (for long), +0.7R_scaled = candle high (for short)
R_SCALE = 0.7
schedule_long = [
    (0, -1.0), (21, -0.7), (42, -0.5), (63, -0.2), (84, 0.0),
    (105, +0.5), (126, +1.0), (147, +1.5), (168, +2.0),
    (189, +2.5), (210, +3.0), (231, +3.5), (252, +4.0), (273, +4.5),
]
schedule_short = [
    (0, +1.0), (21, +0.7), (42, +0.5), (63, +0.2), (84, 0.0),
    (105, -0.5), (126, -1.0), (147, -1.5), (168, -2.0),
    (189, -2.5), (210, -3.0), (231, -3.5), (252, -4.0), (273, -4.5),
]
TP_R = 3.5  # 5x original candle range

# ─── Session setup ───────────────────────────────────────────
data['jst'] = data['time'] + timedelta(hours=9)
data['jst_date'] = data['jst'].dt.date
data['sd'] = data['jst_date'].astype(str)
data.loc[data['jst'].dt.hour < 7, 'sd'] = (data['jst_date'] - timedelta(days=1)).astype(str)

# ─── Simulate ────────────────────────────────────────────────
trades = []
trig_idx = 0
n_trig = len(triggers)
in_trade = False
td = {}

for sd_id, grp in data.groupby('sd', sort=False):
    grp = grp.sort_values('time')
    if len(grp) == 0: continue
    sess_start = grp['time'].iloc[0]

    while trig_idx < n_trig and triggers[trig_idx]['time'] < sess_start:
        trig_idx += 1

    if in_trade:
        grp_trade = grp[grp['time'] >= td['entry_time']]
        schedule = schedule_long if td['side'] == 1 else schedule_short
        for _, row in grp_trade.iterrows():
            t = row['time']; h = row['high']; l = row['low']
            # Max hold 7 days
            if (t - td['entry_time']).total_seconds() >= 604800:
                td['exit_price'] = row['close']
                td['exit_time'] = t
                td['pnl_r'] = (row['close'] - td['entry_price']) / td['R'] if td['side'] == 1 else (td['entry_price'] - row['close']) / td['R']
                td['max_r'] = max(td['max_r'], td['pnl_r'])
                td['stopped'] = False; td['expired'] = True
                trades.append(td); in_trade = False; break
            # Stop check
            stopped = (td['side'] == 1 and l <= td['current_stop']) or (td['side'] == -1 and h >= td['current_stop'])
            if stopped:
                td['exit_price'] = td['current_stop']
                td['exit_time'] = t
                td['pnl_r'] = (td['current_stop'] - td['entry_price']) / td['R'] if td['side'] == 1 else (td['entry_price'] - td['current_stop']) / td['R']
                td['max_r'] = max(td['max_r'], td['pnl_r'])
                td['stopped'] = True; td['expired'] = False
                trades.append(td); in_trade = False; break
            # Update trailing stop
            mins = (t - td['entry_time']).total_seconds() / 60
            new_stop = td['current_stop']
            for si in range(len(schedule) - 1):
                if schedule[si][0] <= mins < schedule[si + 1][0]:
                    cand = td['entry_price'] + schedule[si][1] * td['R']
                    if (td['side'] == 1 and cand > new_stop) or (td['side'] == -1 and cand < new_stop):
                        new_stop = cand
                    break
                elif mins >= schedule[-1][0]:
                    cand = td['entry_price'] + schedule[-1][1] * td['R']
                    if (td['side'] == 1 and cand > new_stop) or (td['side'] == -1 and cand < new_stop):
                        new_stop = cand
                    break
            td['current_stop'] = new_stop
            # Track max favorable move
            fav = (h - td['entry_price']) / td['R'] if td['side'] == 1 else (td['entry_price'] - l) / td['R']
            td['max_r'] = max(td['max_r'], fav)

    if not in_trade:
        while trig_idx < n_trig:
            tc = triggers[trig_idx]
            schedule = schedule_long if tc['side'] == 1 else schedule_short
            entry_price = tc['high'] if tc['side'] == 1 else tc['low']
            initial_stop = tc['low'] if tc['side'] == 1 else tc['high']
            R_scaled = tc['R'] / R_SCALE
            bd = grp[grp['time'] > tc['time']]
            if len(bd) == 0: break
            entry_row = None
            for _, r in bd.iterrows():
                if (tc['side'] == 1 and r['high'] >= entry_price) or (tc['side'] == -1 and r['low'] <= entry_price):
                    entry_row = r; break
            if entry_row is not None and R_scaled > 0:
                in_trade = True
                entry_time = entry_row['time']
                td = {
                    'side': tc['side'],
                    'trigger_time': tc['time'],
                    'entry_time': entry_time,
                    'entry_price': entry_price,
                    'L': tc['low'], 'H': tc['high'],
                    'R': R_scaled,
                    'current_stop': entry_price + schedule[0][1] * R_scaled,
                    'max_r': 0.0, 'stopped': False, 'expired': False,
                    'exit_price': None, 'pnl_r': None, 'exit_time': None,
                    'sd': sd_id,
                    'candle_pct': tc['candle_pct'],
                    'touched_ema': tc['touched_ema'],
                    'ema_val': tc['ema_val'],
                }
                # Process remaining bars in current session
                remaining = grp[grp['time'] > entry_time]
                for _, r2 in remaining.iterrows():
                    h = r2['high']; l = r2['low']; t = r2['time']
                    if (t - entry_time).total_seconds() >= 604800:
                        td['exit_price'] = r2['close']
                        td['exit_time'] = t
                        td['pnl_r'] = (r2['close'] - entry_price)/R_scaled if tc['side'] == 1 else (entry_price - r2['close'])/R_scaled
                        td['max_r'] = max(td['max_r'], td['pnl_r'])
                        td['stopped'] = False; td['expired'] = True
                        trades.append(td); in_trade = False; break
                    stopped = (tc['side'] == 1 and l <= td['current_stop']) or (tc['side'] == -1 and h >= td['current_stop'])
                    if stopped:
                        td['exit_price'] = td['current_stop']
                        td['exit_time'] = t
                        td['pnl_r'] = (td['current_stop'] - entry_price)/R_scaled if tc['side'] == 1 else (entry_price - td['current_stop'])/R_scaled
                        td['max_r'] = max(td['max_r'], td['pnl_r'])
                        td['stopped'] = True; td['expired'] = False
                        trades.append(td); in_trade = False; break
                    mins = (t - entry_time).total_seconds() / 60
                    new_stop = td['current_stop']
                    for si in range(len(schedule) - 1):
                        if schedule[si][0] <= mins < schedule[si + 1][0]:
                            cand = entry_price + schedule[si][1] * R_scaled
                            if (tc['side'] == 1 and cand > new_stop) or (tc['side'] == -1 and cand < new_stop):
                                new_stop = cand
                            break
                        elif mins >= schedule[-1][0]:
                            cand = entry_price + schedule[-1][1] * R_scaled
                            if (tc['side'] == 1 and cand > new_stop) or (tc['side'] == -1 and cand < new_stop):
                                new_stop = cand
                            break
                    td['current_stop'] = new_stop
                    fav = (h - entry_price)/R_scaled if tc['side'] == 1 else (entry_price - l)/R_scaled
                    td['max_r'] = max(td['max_r'], fav)
            trig_idx += 1
            if in_trade: break

df = pd.DataFrame(trades)
print(f'Total trades: {len(df)}', flush=True)

# ─── Analysis ────────────────────────────────────────────────
df['tp_hit'] = df['max_r'] >= TP_R
df['pnl_5r'] = np.where(df['tp_hit'], TP_R, df['pnl_r'])
df['entry_time'] = pd.to_datetime(df['entry_time'])
df['exit_time'] = pd.to_datetime(df['exit_time'])
df['mins_in_trade'] = (df['exit_time'] - df['entry_time']).dt.total_seconds() / 60

total_r = df['pnl_5r'].sum()
wr = (df['pnl_5r'] > 0).sum() / len(df) * 100
avg_r = df['pnl_5r'].mean()
longs = df[df['side'] == 1]
shorts = df[df['side'] == -1]

print(f'\n{"="*95}')
print(f' MEAN REVERSION 15-min + 1h 50 EMA FILTER')
print(f' {"="*95}')
print(f' R_scaled = R / {R_SCALE} so ±0.7R_scaled = candle low/high')
print(f' TP: {TP_R}R_scaled (= {TP_R/R_SCALE:.0f}x candle range)')
print(f' 1h 50 EMA filter: {"ON" if TREND_FILTER else "OFF"}')
print(f' Trades: {len(df)} (longs: {len(longs)}, shorts: {len(shorts)})')
print(f' WR: {wr:.1f}%   Avg: {avg_r:+.3f}R   Total: {total_r:+.1f}R')
print(f' Avg win: {df[df["pnl_5r"]>0]["pnl_5r"].mean():+.3f}R   Avg loss: {df[df["pnl_5r"]<=0]["pnl_5r"].mean():+.3f}R')

for label, sub in [('LONGS', longs), ('SHORTS', shorts)]:
    if len(sub) == 0: continue
    w = (sub['pnl_5r'] > 0).sum()
    print(f' {label}: {len(sub):>4d} trades, WR={w/len(sub)*100:>5.1f}%, Total={sub["pnl_5r"].sum():>+7.1f}R')

# Hold time
print(f'\n Hold time:')
for lbl, lo, hi in [('<1h', 0, 60), ('1-6h', 60, 360), ('6-24h', 360, 1440), ('1-3d', 1440, 4320), ('3-7d', 4320, 60480)]:
    sub = df[(df['mins_in_trade'] >= lo) & (df['mins_in_trade'] < hi)]
    if len(sub) == 0: continue
    w = (sub['pnl_5r'] > 0).sum()
    print(f'  {lbl:>5s}: {len(sub):>4d} trades | WR={w/len(sub)*100:>5.1f}% | Total={sub["pnl_5r"].sum():>+8.1f}R')

# Year-by-year
print(f'\n Year-by-year:')
df['yr'] = [s[:4] for s in df['sd']]
for yr, g in df.groupby('yr'):
    print(f'  {yr}: {len(g):>4d} trades, WR={(g["pnl_5r"]>0).sum()/len(g)*100:>5.1f}%, Total={g["pnl_5r"].sum():>+8.1f}R')

# ─── Export ──────────────────────────────────────────────────
df['entry_dow'] = (df['entry_time'] + timedelta(hours=9)).dt.dayofweek
df['hold_days'] = df['mins_in_trade'] / (24 * 60)
exp = df[['side','sd','trigger_time','entry_time','entry_price','R','candle_pct',
          'touched_ema','exit_price','exit_time','pnl_r','max_r','pnl_5r',
          'stopped','expired','tp_hit','mins_in_trade','hold_days']].copy()
for c in ['trigger_time','entry_time','exit_time']: exp[c] = exp[c].astype(str)
exp['pnl_r'] = exp['pnl_r'].round(2)
exp['pnl_5r'] = exp['pnl_5r'].round(2)
exp['mins_in_trade'] = exp['mins_in_trade'].round(1)
exp.to_csv(Path(__file__).parent / 'tradebook_meanrev.csv', index=False)
print(f'\n Exported: tradebook_meanrev.csv')
print(f'Total time: {__import__("time").time()-t0:.1f}s')
