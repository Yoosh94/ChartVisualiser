"""Debug — print one trade example per strategy with full candle data."""
import pandas as pd, numpy as np, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')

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

# Build daily candles
daily = data.groupby('sd').agg(
    open=('open','first'), high=('high','max'), low=('low','min'),
    close=('close','last'),
).reset_index()
daily['bullish'] = daily['close'] > daily['open']

def compute_ema(values, n=10):
    k = 2 / (n + 1)
    ema = np.zeros(len(values))
    ema[0] = values[0]
    for i in range(1, len(values)):
        ema[i] = values[i] * k + ema[i-1] * (1 - k)
    return ema

# Build 3-min data
session_data = {}
for sd_id, grp in data.groupby('sd', sort=False):
    grp = grp.sort_values('jst_min')
    grp3 = grp.set_index('time').resample('3min').agg(
        open=('open','first'), high=('high','max'),
        low=('low','min'), close=('close','last')
    ).dropna()
    if len(grp3) < 15: continue
    opens = grp3['open'].values.astype(float)
    highs = grp3['high'].values.astype(float)
    lows = grp3['low'].values.astype(float)
    closes = grp3['close'].values.astype(float)
    ema10 = compute_ema(closes, 10)
    times = grp3.index.values
    jst_times = pd.to_datetime(times) + timedelta(hours=9)
    jst_str = jst_times.strftime('%H:%M')
    session_data[sd_id] = (opens, highs, lows, closes, ema10, times, jst_str)

def print_s1_example(sd_id):
    sd_idx = daily['sd'].tolist().index(sd_id)
    if sd_idx == 0: return None
    today = daily.iloc[sd_idx]
    yest = daily.iloc[sd_idx - 1]
    if today['open'] <= yest['high']: return None
    
    opens, highs, lows, closes, ema10, times, jst_str = session_data[sd_id]
    n = len(closes)
    
    levels = [yest['high']]
    if yest['bullish']: levels.append(yest['close'])
    else: levels.append(yest['open'])
    
    print(f'\n{"="*100}')
    print(f'S1 GAP-UP LONG — Session: {sd_id}')
    print(f'{"="*100}')
    print(f'Yesterday: O={yest["open"]:.2f} H={yest["high"]:.2f} L={yest["low"]:.2f} C={yest["close"]:.2f} {"BULL" if yest["bullish"] else "BEAR"}')
    print(f'Today:     O={today["open"]:.2f} H={today["high"]:.2f} L={today["low"]:.2f} C={today["close"]:.2f}')
    print(f'Gap up: {today["open"]:.2f} > {yest["high"]:.2f} = {today["open"] > yest["high"]}')
    print(f'Liquidity levels: {levels}')
    
    retraced = ema_crossed = False
    trigger = entry_level = stop_price = None
    sess_low = float('inf')
    
    for i in range(n):
        sess_low = min(sess_low, lows[i])
        if not retraced:
            for lvl in levels:
                if lows[i] <= lvl:
                    retraced = True; break
            if not retraced: continue
        if not ema_crossed:
            if closes[i] > ema10[i]: ema_crossed = True
            else: continue
        if trigger is None and closes[i] < opens[i] and closes[i] > ema10[i]:
            trigger = i; entry_level = highs[i]; stop_price = sess_low
            break
    
    if trigger is None: print('No trigger found'); return None
    
    print(f'\nTrigger candle #{trigger} at {jst_str[trigger]}: '
          f'O={opens[trigger]:.2f} H={highs[trigger]:.2f} L={lows[trigger]:.2f} C={closes[trigger]:.2f} '
          f'EMA={ema10[trigger]:.2f}')
    print(f'Trigger: bearish={closes[trigger] < opens[trigger]}, above_EMA={closes[trigger] > ema10[trigger]}')
    print(f'Entry level: {entry_level:.2f}')
    print(f'Session low up to trigger: {stop_price:.2f}')
    print(f'R = {entry_level:.2f} - {stop_price:.2f} = {entry_level - stop_price:.2f} pts')
    
    # Find breakout
    for j in range(trigger + 1, n):
        if highs[j] >= entry_level:
            print(f'Breakout at candle #{j} ({jst_str[j]}): high={highs[j]:.2f} >= {entry_level:.2f}')
            break
    
    # Print candles around trigger
    print(f'\nCandles around trigger (+/- 5):')
    print(f'{"Idx":>4s} {"Time":>6s} {"Open":>8s} {"High":>8s} {"Low":>8s} {"Close":>8s} {"EMA":>8s} {"Above?":>6s} {"Bear?":>6s}')
    for i in range(max(0, trigger-5), min(n, trigger+6)):
        abv = 'YES' if closes[i] > ema10[i] else 'no'
        brs = 'BEAR' if closes[i] < opens[i] else 'BULL'
        print(f'{i:>4d} {jst_str[i]:>6s} {opens[i]:>8.2f} {highs[i]:>8.2f} {lows[i]:>8.2f} {closes[i]:>8.2f} {ema10[i]:>8.2f} {abv:>6s} {brs:>6s}')
    
    # Show what happened after entry
    entry_fill = entry_level
    R = entry_level - stop_price
    print(f'\nAfter entry (fill={entry_fill:.2f}, R={R:.2f}):')
    print(f'  Session close: {closes[-1]:.2f}  PnL = {(closes[-1]-entry_fill)/R:.2f}R')
    
    # Check if target/stop hit
    for tg in [1.0, 2.0, 3.0]:
        tgt = entry_fill + tg * R
        for j in range(trigger + 1, n):
            if highs[j] >= tgt:
                print(f'  Target +{tg}R ({tgt:.2f}) hit at candle #{j} ({jst_str[j]})')
                break
            if lows[j] <= stop_price:
                print(f'  Stop (-1R) hit at candle #{j} ({jst_str[j]})')
                break
    
    return sd_id

def print_s2_example(sd_id):
    sd_idx = daily['sd'].tolist().index(sd_id)
    if sd_idx == 0: return None
    today = daily.iloc[sd_idx]
    yest = daily.iloc[sd_idx - 1]
    if not (yest['low'] < today['open'] < yest['high']): return None
    
    opens, highs, lows, closes, ema10, times, jst_str = session_data[sd_id]
    n = len(closes)
    
    breakout = below_ema = False
    trigger = entry_level = stop_price = None
    sess_high = -float('inf')
    
    for i in range(n):
        sess_high = max(sess_high, highs[i])
        if not breakout:
            if highs[i] > yest['high']: breakout = True
            else: continue
        if not below_ema:
            if closes[i] < ema10[i]: below_ema = True
            else: continue
        if trigger is None and closes[i] > opens[i] and closes[i] < ema10[i]:
            trigger = i; entry_level = lows[i]; stop_price = sess_high
            break
    
    if trigger is None: return None
    
    print(f'\n{"="*100}')
    print(f'S2 HIGH BREAK SHORT — Session: {sd_id}')
    print(f'{"="*100}')
    print(f'Yesterday: O={yest["open"]:.2f} H={yest["high"]:.2f} L={yest["low"]:.2f} C={yest["close"]:.2f}')
    print(f'Today:     O={today["open"]:.2f} H={today["high"]:.2f} L={today["low"]:.2f} C={today["close"]:.2f}')
    print(f'Trigger #{trigger} at {jst_str[trigger]}: O={opens[trigger]:.2f} H={highs[trigger]:.2f} L={lows[trigger]:.2f} C={closes[trigger]:.2f} EMA={ema10[trigger]:.2f}')
    print(f'Entry: break below {entry_level:.2f}')
    print(f'Session high up to trigger: {stop_price:.2f}')
    print(f'R = {stop_price:.2f} - {entry_level:.2f} = {stop_price - entry_level:.2f} pts')
    
    R = stop_price - entry_level
    entry_fill = entry_level
    for tg in [1.0, 2.0, 3.0]:
        tgt = entry_fill - tg * R
        for j in range(trigger + 1, n):
            if lows[j] <= tgt:
                print(f'  Target +{tg}R ({tgt:.2f}) hit at candle #{j} ({jst_str[j]})')
                break
            if highs[j] >= stop_price:
                print(f'  Stop (-1R) hit at candle #{j} ({jst_str[j]})')
                break
    
    return sd_id

def print_s3_example(sd_id):
    sd_idx = daily['sd'].tolist().index(sd_id)
    if sd_idx == 0: return None
    today = daily.iloc[sd_idx]
    yest = daily.iloc[sd_idx - 1]
    if not (yest['low'] < today['open'] < yest['high']): return None
    
    opens, highs, lows, closes, ema10, times, jst_str = session_data[sd_id]
    n = len(closes)
    
    breakdown = above_ema = False
    trigger = entry_level = stop_price = None
    sess_low = float('inf')
    
    for i in range(n):
        sess_low = min(sess_low, lows[i])
        if not breakdown:
            if lows[i] < yest['low']: breakdown = True
            else: continue
        if not above_ema:
            if closes[i] > ema10[i]: above_ema = True
            else: continue
        if trigger is None and closes[i] < opens[i] and closes[i] > ema10[i]:
            trigger = i; entry_level = highs[i]; stop_price = sess_low
            break
    
    if trigger is None: return None
    
    print(f'\n{"="*100}')
    print(f'S3 LOW BREAK LONG — Session: {sd_id}')
    print(f'{"="*100}')
    print(f'Yesterday: O={yest["open"]:.2f} H={yest["high"]:.2f} L={yest["low"]:.2f} C={yest["close"]:.2f}')
    print(f'Today:     O={today["open"]:.2f} H={today["high"]:.2f} L={today["low"]:.2f} C={today["close"]:.2f}')
    print(f'Trigger #{trigger} at {jst_str[trigger]}: O={opens[trigger]:.2f} H={highs[trigger]:.2f} L={lows[trigger]:.2f} C={closes[trigger]:.2f} EMA={ema10[trigger]:.2f}')
    print(f'Entry: break above {entry_level:.2f}')
    print(f'Session low up to trigger: {stop_price:.2f}')
    print(f'R = {entry_level:.2f} - {stop_price:.2f} = {entry_level - stop_price:.2f} pts')
    
    R = entry_level - stop_price
    entry_fill = entry_level
    for tg in [1.0, 2.0, 3.0]:
        tgt = entry_fill + tg * R
        for j in range(trigger + 1, n):
            if highs[j] >= tgt:
                print(f'  Target +{tg}R ({tgt:.2f}) hit at candle #{j} ({jst_str[j]})')
                break
            if lows[j] <= stop_price:
                print(f'  Stop (-1R) hit at candle #{j} ({jst_str[j]})')
                break
    
    return sd_id

# Find sessions that had trades — pick recent ones
sessions_with_data = list(session_data.keys())
# S1 needs gap up
for sd_id in reversed(sessions_with_data):
    if print_s1_example(sd_id):
        break

for sd_id in reversed(sessions_with_data):
    if print_s2_example(sd_id):
        break

for sd_id in reversed(sessions_with_data):
    if print_s3_example(sd_id):
        break

print(f'\n{"="*100}')
print(f'DONE')
