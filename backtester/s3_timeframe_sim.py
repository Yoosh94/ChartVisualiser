"""
S3 LowBreakLong — final simulation across 1min, 2min, 3min, 5min.
Filters: Depth>0.05% + EMA slope>=0.02% + H9-12 JST + trigger body<=50%.
Tests both scaled EMA (~30min coverage) and unscaled EMA (10).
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

daily = data.groupby('sd').agg(open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')).reset_index()

print(f'Loaded {len(data)} rows ({__import__("time").time()-t0:.1f}s)', flush=True)

def compute_ema(values, n):
    k = 2 / (n + 1)
    ema = np.zeros(len(values))
    ema[0] = values[0]
    for i in range(1, len(values)):
        ema[i] = values[i] * k + ema[i-1] * (1 - k)
    return ema

def simulate(df, target_r):
    max_r = df['max_r'].values
    stopped = df['stopped'].values.astype(bool)
    pnls = np.where(max_r >= target_r, target_r, max_r)
    pnls = np.where(stopped & (max_r < target_r), -1.0, pnls)
    return pnls

def run_backtest(data, daily, tf, ema_n):
    """Run S3 on given timeframe and EMA period. Returns trade list."""
    trades = []
    for sd_id, grp in data.groupby('sd', sort=False):
        grp = grp.sort_values('jst_min')
        grp_tf = grp.set_index('time').resample(tf).agg(
            open=('open','first'), high=('high','max'), low=('low','min'), close=('close','last')
        ).dropna()
        if len(grp_tf) < 15: continue
        
        opens = grp_tf['open'].values.astype(float)
        highs = grp_tf['high'].values.astype(float)
        lows = grp_tf['low'].values.astype(float)
        closes = grp_tf['close'].values.astype(float)
        if len(closes) < ema_n + 2: continue
        ema = compute_ema(closes, ema_n)
        
        jst_t = pd.to_datetime(grp_tf.index.values) + timedelta(hours=9)
        jst_hours = jst_t.hour + jst_t.minute / 60
        
        sd_idx = daily['sd'].tolist().index(sd_id)
        if sd_idx == 0: continue
        yest = daily.iloc[sd_idx - 1]
        today = daily.iloc[sd_idx]
        if not (yest['low'] < today['open'] < yest['high']): continue
        
        n = len(closes)
        breakdown = above_ema = False
        trigger = None
        sess_low = float('inf')
        bd = 0.0
        
        for i in range(n):
            sess_low = min(sess_low, lows[i])
            if not breakdown:
                if lows[i] < yest['low']:
                    breakdown = True; bd = (yest['low'] - lows[i]) / yest['low'] * 100
                else: continue
            if not above_ema:
                if closes[i] > ema[i]: above_ema = True
                else: continue
            if closes[i] < opens[i] and closes[i] > ema[i]:
                trigger = i; break
        
        if trigger is None: continue
        
        rng = highs[trigger] - lows[trigger]
        body_pct = abs(closes[trigger] - opens[trigger]) / rng if rng > 0 else 0
        ema_slope = (ema[trigger] - ema[max(0,trigger-3)]) / ema[max(0,trigger-3)] * 100 if trigger >= 3 else 0
        entry_hour = jst_hours[trigger]
        
        if bd <= 0.05 or ema_slope < 0.02 or body_pct > 0.5: continue
        if not (entry_hour >= 9 and entry_hour < 12): continue
        
        entry_level = highs[trigger]
        stop_price = sess_low
        R = entry_level - stop_price
        if R <= 0: continue
        
        entry_bar = None
        for j in range(trigger + 1, n):
            if highs[j] >= entry_level: entry_bar = j; break
        if entry_bar is None: continue
        
        max_r = 0.0
        stopped = False
        for k in range(entry_bar, n):
            peak_r = (highs[k] - entry_level) / R
            max_r = max(max_r, peak_r)
            if lows[k] <= stop_price: stopped = True; break
        if not stopped:
            pnl_close = (closes[-1] - entry_level) / R
            max_r = max(max_r, pnl_close)
        
        trades.append({
            'max_r': max_r, 'stopped': stopped, 'sd': sd_id, 'entry_hour': entry_hour,
            'stop_price': stop_price, 'entry_level': entry_level,
            'ema_slope': ema_slope, 'breakdown_depth': bd, 'body_pct': body_pct,
        })
    return pd.DataFrame(trades)

# ─── CONFIGURATIONS ────────────────────────────────────────────────
# (tf_label, tf, scaled_ema, unscaled_ema)
configs = [
    ('1min', '1min', 30, 10),
    ('2min', '2min', 15, 10),
    ('3min', '3min', 10, 10),
    ('5min', '5min', 6, 10),
]

all_summaries = []

for tf_label, tf, ema_scaled, ema_unscaled in configs:
    for ema_n, ema_desc in [(ema_scaled, f'scaled EMA{ema_scaled}'),
                              (ema_unscaled, 'EMA10')]:
        t1 = __import__('time').time()
        df_tf = run_backtest(data, daily, tf, ema_n)
        elapsed = __import__('time').time() - t1
        
        if len(df_tf) < 10:
            print(f'{tf_label:>6s} {ema_desc:>15s}: {len(df_tf):>4d} trades — too few')
            continue
        
        # Find best target
        targets = [1.0, 2.0, 3.0, 4.0, 5.0]
        best_tot = -999; best_target = 0
        for t in targets:
            pnls = simulate(df_tf, t)
            tot = pnls.sum()
            if tot > best_tot:
                best_tot = tot; best_target = t
        
        print(f'\n{"="*100}')
        print(f'{tf_label} {ema_desc} — {len(df_tf)} trades ({elapsed:.0f}s)')
        print(f'{"="*100}')
        print(f'{"Target":>8s} {"WR":>6s} {"Avg":>7s} {"Total":>8s}')
        print(f'{"-"*8} {"-"*6} {"-"*7} {"-"*8}')
        for t in targets:
            pnls = simulate(df_tf, t)
            wr = (pnls > 0).sum() / len(pnls) * 100
            print(f'{t:>5.0f}R: {wr:>5.1f}% {pnls.mean():>+7.3f}R {pnls.sum():>+8.1f}R')
        
        # Year-by-year at best target
        df_tf['year'] = pd.to_datetime([str(s)[:4] for s in df_tf['sd']], errors='coerce').year
        print(f'\n  Year-by-year (target {best_target:.0f}R, total {best_tot:+.1f}R):')
        for yr, grp in df_tf.groupby('year'):
            pnls = simulate(grp, best_target)
            print(f'  {int(yr):>5d}: {len(grp):>4d} trades, WR={(pnls>0).sum()/len(pnls)*100:>5.1f}%, '
                  f'Avg={pnls.mean():>+7.3f}R, PnL={pnls.sum():>+8.1f}R')
        
        all_summaries.append({
            'label': f'{tf_label} {ema_desc}',
            'trades': len(df_tf), 'best_target': best_target, 'best_tot': best_tot,
        })

# ─── SUMMARY TABLE ─────────────────────────────────────────────────
print(f'\n{"="*100}')
print(f'FINAL SUMMARY — sorted by total R')
print(f'{"="*100}')
print(f'{"Strategy":>30s} {"Trades":>6s} {"BestTgt":>8s} {"TotalR":>8s}')
print(f'{"-"*30} {"-"*6} {"-"*8} {"-"*8}')
all_summaries.sort(key=lambda x: x['best_tot'], reverse=True)
for s in all_summaries:
    print(f'{s["label"]:>30s} {s["trades"]:>6d} {s["best_target"]:>5.0f}R  {s["best_tot"]:>+8.1f}R')

print(f'\nTotal time: {__import__("time").time()-t0:.1f}s')
