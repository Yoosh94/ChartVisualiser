"""
15min EMA reversal — 100pt buffer + 200SMA trend filter (global).
Long only when price > 200SMA. Short only when price < 200SMA.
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

# Global 15min resample
ohlc_all = data.set_index('time').resample('15min').agg(
    open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')
).dropna()
closes_all = ohlc_all['close'].values.astype(float)

# Global 200SMA
n_all = len(closes_all)
sma200_full = np.zeros(n_all)
cum = np.cumsum(closes_all)
for i in range(n_all):
    if i < 200:
        sma200_full[i] = cum[i] / (i + 1)
    else:
        sma200_full[i] = (cum[i] - cum[i-200]) / 200

ohlc_all['sma200'] = sma200_full
ohlc_all['above_sma200'] = ohlc_all['close'] >= ohlc_all['sma200']

# Add JST info
jst_all = pd.to_datetime(ohlc_all.index) + timedelta(hours=9)
ohlc_all['jst_hr'] = jst_all.hour + jst_all.minute / 60
jst_date = jst_all.date.astype(str)
sd_all = []
for d, h in zip(jst_date, jst_all.hour):
    if h < 7:
        dt = pd.Timestamp(str(d)) - timedelta(days=1)
        sd_all.append(str(dt.date()))
    else:
        sd_all.append(d)
ohlc_all['sd'] = sd_all

print(f'Global 15min bars: {len(ohlc_all)} ({__import__("time").time()-t0:.1f}s)', flush=True)

trades = []

for sd_id, sess in ohlc_all.groupby('sd', sort=False):
    sess = sess.sort_index()
    n = len(sess)
    if n < 15: continue
    
    opens = sess['open'].values.astype(float)
    highs = sess['high'].values.astype(float)
    lows = sess['low'].values.astype(float)
    closes = sess['close'].values.astype(float)
    above_sma = sess['above_sma200'].values
    jst_hrs = sess['jst_hr'].values
    
    # 10 EMA (per session)
    k10 = 2 / (10 + 1); ema10 = np.zeros(n); ema10[0] = closes[0]
    for i in range(1, n): ema10[i] = closes[i] * k10 + ema10[i-1] * (1 - k10)
    
    last_close = closes[-1]
    
    i = 1
    while i < n:
        # LONG: in uptrend + bullish cross + bearish candle
        if above_sma[i] and closes[i-1] <= ema10[i-1] and closes[i] > ema10[i]:
            j = i; found = False
            while j < n:
                if closes[j] < ema10[j]: i = j; break
                if closes[j] < opens[j] and closes[j] > ema10[j]:
                    entry = highs[j]; stop = lows[j] - STOP_BUFFER
                    R_unit = entry - stop
                    if R_unit > 0 and jst_hrs[j] >= 9:
                        for k in range(j + 1, n):
                            if highs[k] >= entry:
                                max_r = 0.0; stopped = False
                                for m in range(k, n):
                                    pr = (highs[m] - entry) / R_unit
                                    max_r = max(max_r, pr)
                                    if lows[m] <= stop:
                                        stopped = True; exit_r = -1.0; break
                                if not stopped: exit_r = (last_close - entry) / R_unit; max_r = max(max_r, exit_r)
                                trades.append({'dir': 'LONG', 'sd': sd_id, 'max_r': max_r, 'pnl': exit_r, 'stopped': stopped, 'entry_hr': jst_hrs[k]})
                                break
                    found = True; i = j + 1; break
                j += 1
            if found: continue
            i += 1
        
        # SHORT: in downtrend + bearish cross + bullish candle
        elif not above_sma[i] and closes[i-1] >= ema10[i-1] and closes[i] < ema10[i]:
            j = i; found = False
            while j < n:
                if closes[j] > ema10[j]: i = j; break
                if closes[j] > opens[j] and closes[j] < ema10[j]:
                    entry = lows[j]; stop = highs[j] + STOP_BUFFER
                    R_unit = stop - entry
                    if R_unit > 0 and jst_hrs[j] >= 9:
                        for k in range(j + 1, n):
                            if lows[k] <= entry:
                                max_r = 0.0; stopped = False
                                for m in range(k, n):
                                    pr = (entry - lows[m]) / R_unit
                                    max_r = max(max_r, pr)
                                    if highs[m] >= stop:
                                        stopped = True; exit_r = -1.0; break
                                if not stopped: exit_r = (entry - last_close) / R_unit; max_r = max(max_r, exit_r)
                                trades.append({'dir': 'SHORT', 'sd': sd_id, 'max_r': max_r, 'pnl': exit_r, 'stopped': stopped, 'entry_hr': jst_hrs[k]})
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
    return np.where(df['max_r'].values >= target_r, target_r, df['pnl'].values)

for direction in ['LONG', 'SHORT', 'ALL']:
    sub = df if direction == 'ALL' else df[df['dir'] == direction]
    if len(sub) < 5: continue
    base = sub['pnl']
    wr = (base > 0).sum() / len(sub) * 100
    print(f'\n{"="*100}')
    print(f'{direction} — {len(sub)} trades (200SMA trend filter)')
    print(f'{"="*100}')
    print(f'  Hold: WR={wr:.1f}%  Avg={base.mean():+.3f}R  Total={base.sum():+.1f}R')
    print(f'  Stopped: {sub["stopped"].sum()}/{len(sub)} ({sub["stopped"].mean()*100:.1f}%)')
    
    print(f'\n  R distribution:')
    for rt in [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0]:
        hit = (sub['max_r'].abs() >= rt).sum()
        print(f'    >= {rt:>3.1f}R: {hit/len(sub)*100:>5.1f}%')
    
    print(f'\n  Take-profit:')
    for target in [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0]:
        pnls = simulate(sub, target)
        wr = (pnls > 0).sum() / len(pnls) * 100
        print(f'    {target:>4.1f}R: WR={wr:>5.1f}%  Avg={pnls.mean():>+7.3f}R  Total={pnls.sum():>+8.1f}R')
    
    print(f'\n  Year-by-year (no target):')
    sub_c = sub.copy(); sub_c['yr'] = [s[:4] for s in sub_c['sd']]
    for yr, g in sub_c.groupby('yr'):
        w = (g['pnl'] > 0).sum() / len(g) * 100
        print(f'  {yr:>5s}: {len(g):>4d} trades, WR={w:>5.1f}%, Avg={g["pnl"].mean():>+7.3f}R, Total={g["pnl"].sum():>+8.1f}R')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
