"""
15min EMA reversal — session-based, exit at session end.
Stop = trigger candle ± 100pts. Entry 09:00+, close at 06:59 JST.
"""
import pandas as pd, numpy as np, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
t0 = __import__('time').time()
STOP_BUFFER = 100.0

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
data['sd'] = data['jst_date'].astype(str)
data.loc[data['jst'].dt.hour < 7, 'sd'] = (data['jst_date'] - timedelta(days=1)).astype(str)

print(f'Loaded {len(data)} rows ({__import__("time").time()-t0:.1f}s)', flush=True)

trades = []

for sd_id, grp in data.groupby('sd', sort=False):
    grp = grp.sort_values('jst_min')
    # Resample to 15min within this session
    ohlc = grp.set_index('time').resample('15min').agg(
        open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')
    ).dropna()
    n = len(ohlc)
    if n < 12: continue
    
    opens = ohlc['open'].values.astype(float)
    highs = ohlc['high'].values.astype(float)
    lows = ohlc['low'].values.astype(float)
    closes = ohlc['close'].values.astype(float)
    times = ohlc.index.values
    jst_t = pd.to_datetime(times) + timedelta(hours=9)
    jst_hrs = jst_t.hour + jst_t.minute / 60
    
    # 10-EMA
    k = 2 / (10 + 1)
    ema10 = np.zeros(n)
    ema10[0] = closes[0]
    for i in range(1, n):
        ema10[i] = closes[i] * k + ema10[i-1] * (1 - k)
    
    last_close = closes[-1]
    
    i = 1
    while i < n:
        # BULLISH CROSS → look for bearish candle above EMA → LONG
        if closes[i-1] <= ema10[i-1] and closes[i] > ema10[i]:
            j = i
            found = False
            while j < n:
                if closes[j] < ema10[j]:  # back below EMA
                    i = j; break
                if closes[j] < opens[j] and closes[j] > ema10[j]:
                    entry = highs[j]
                    stop = lows[j] - STOP_BUFFER
                    R_unit = entry - stop
                    if R_unit > 0 and jst_hrs[j] >= 9:
                        for k in range(j + 1, n):
                            if highs[k] >= entry:
                                max_r = 0.0
                                exit_r = 0.0
                                stopped = False
                                for m in range(k, n):
                                    pr = (highs[m] - entry) / R_unit
                                    max_r = max(max_r, pr)
                                    if lows[m] <= stop:
                                        stopped = True
                                        exit_r = -1.0
                                        break
                                if not stopped:
                                    exit_r = (last_close - entry) / R_unit
                                    max_r = max(max_r, exit_r)
                                trades.append({
                                    'dir': 'LONG', 'sd': sd_id,
                                    'entry': entry, 'stop': stop,
                                    'R': R_unit, 'max_r': max_r,
                                    'pnl': exit_r, 'stopped': stopped,
                                    'entry_hr': jst_hrs[k],
                                })
                                break
                    found = True; i = j + 1; break
                j += 1
            if found: continue
            i += 1
        
        # BEARISH CROSS → look for bullish candle below EMA → SHORT
        elif closes[i-1] >= ema10[i-1] and closes[i] < ema10[i]:
            j = i
            found = False
            while j < n:
                if closes[j] > ema10[j]:  # back above EMA
                    i = j; break
                if closes[j] > opens[j] and closes[j] < ema10[j]:
                    entry = lows[j]
                    stop = highs[j] + STOP_BUFFER
                    R_unit = stop - entry
                    if R_unit > 0 and jst_hrs[j] >= 9:
                        for k in range(j + 1, n):
                            if lows[k] <= entry:
                                max_r = 0.0
                                stopped = False
                                for m in range(k, n):
                                    pr = (entry - lows[m]) / R_unit
                                    max_r = max(max_r, pr)
                                    if highs[m] >= stop:
                                        stopped = True
                                        exit_r = -1.0
                                        break
                                if not stopped:
                                    exit_r = (entry - last_close) / R_unit
                                    max_r = max(max_r, exit_r)
                                trades.append({
                                    'dir': 'SHORT', 'sd': sd_id,
                                    'entry': entry, 'stop': stop,
                                    'R': R_unit, 'max_r': max_r,
                                    'pnl': exit_r, 'stopped': stopped,
                                    'entry_hr': jst_hrs[k],
                                })
                                break
                    found = True; i = j + 1; break
                j += 1
            if found: continue
            i += 1
        else:
            i += 1

df = pd.DataFrame(trades)
print(f'Total trades: {len(df)}', flush=True)

def simulate(df, target_r):
    pnls = np.where(df['max_r'].values >= target_r, target_r, df['pnl'].values)
    return pnls

for direction in ['LONG', 'SHORT', 'ALL']:
    sub = df if direction == 'ALL' else df[df['dir'] == direction]
    if len(sub) < 5: continue
    
    base = sub['pnl']
    wr = (base > 0).sum() / len(sub) * 100
    print(f'\n{"="*100}')
    print(f'{direction} — {len(sub)} trades')
    print(f'{"="*100}')
    print(f'  Hold to stop/session-end: WR={wr:.1f}%  Avg={base.mean():+.3f}R  Total={base.sum():+.1f}R')
    print(f'  Stopped: {sub["stopped"].sum()}/{len(sub)} ({sub["stopped"].mean()*100:.1f}%)')
    
    print(f'\n  R distribution (peak reached):')
    for rt in [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0]:
        hit = (sub['max_r'].abs() >= rt).sum()
        print(f'    >= {rt:>3.1f}R: {hit/len(sub)*100:>5.1f}%')
    
    print(f'\n  Take-profit targets:')
    print(f'  {"Target":>6s} {"WR":>6s} {"AvgR":>7s} {"TotalR":>8s}')
    for target in [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0]:
        pnls = simulate(sub, target)
        wr = (pnls > 0).sum() / len(pnls) * 100
        print(f'  {target:>5.1f}R: {wr:>5.1f}% {pnls.mean():>+7.3f}R {pnls.sum():>+8.1f}R')
    
    print(f'\n  Year-by-year (no target):')
    sub_c = sub.copy()
    sub_c['yr'] = [s[:4] for s in sub_c['sd']]
    for yr, g in sub_c.groupby('yr'):
        w = (g['pnl'] > 0).sum() / len(g) * 100
        print(f'  {yr:>5s}: {len(g):>4d} trades, WR={w:>5.1f}%, Avg={g["pnl"].mean():>+7.3f}R, Total={g["pnl"].sum():>+8.1f}R')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
