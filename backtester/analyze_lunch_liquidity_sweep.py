"""
Tokyo lunch liquidity sweep pattern (2020-2026 JP225_DUKA, 1-min):

1. TREND: in the 09:00-12:30 JST morning window, take the session high and low.
   Whichever occurs LATER is the "terminal" extreme (low-last => bearish, high-last => bullish).
   Require |high - low| >= MIN_MOVE points, and the terminal extreme must form by 12:00 JST
   (so there's a real pre-lunch consolidation, not a fresh extreme right into 12:30).
2. LIQUIDITY LEVEL: opposite-side extreme of the consolidation between the terminal extreme's
   time and 12:30 (e.g. bearish -> consolidation HIGH).
3. SWEEP: does price pierce that level in the 12:30-12:40 JST window?
4. CONTINUATION: does price make a NEW extreme beyond the terminal extreme, by 15:00 JST?
"""
import pandas as pd
from pathlib import Path
from datetime import timedelta
import time

t0 = time.time()
DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
MIN_MOVE = 500
TERMINAL_CUTOFF = 12 * 60          # terminal extreme must form by 12:00 JST
LUNCH_END = 12 * 60 + 30           # 12:30
SWEEP_END = 12 * 60 + 40           # sweep checked 12:30-12:40
SESSION_CLOSE = 15 * 60            # continuation checked through 15:00

dfs = []
for y in range(2020, 2027):
    p = DATA / f'{y}.csv'
    if p.exists():
        d = pd.read_csv(p)
        d.columns = ['time', 'open', 'high', 'low', 'close', 'volume']
        d['time'] = pd.to_datetime(d['time'], utc=True)
        dfs.append(d)
data = pd.concat(dfs, ignore_index=True).sort_values('time').reset_index(drop=True)
data['jst'] = (data['time'] + timedelta(hours=9)).dt.tz_localize(None)
data['date'] = data['jst'].dt.date
data['tmin'] = data['jst'].dt.hour * 60 + data['jst'].dt.minute
print(f'Loaded {len(data)} rows, {data["date"].nunique()} days ({time.time()-t0:.1f}s)', flush=True)

results = []
for date, day in data.groupby('date', sort=True):
    morning = day[(day['tmin'] >= 9 * 60) & (day['tmin'] <= LUNCH_END)]
    if len(morning) < 60:
        continue

    hi_idx = morning['high'].idxmax()
    lo_idx = morning['low'].idxmin()
    hi_time, hi_px = morning.loc[hi_idx, 'tmin'], morning.loc[hi_idx, 'high']
    lo_time, lo_px = morning.loc[lo_idx, 'tmin'], morning.loc[lo_idx, 'low']

    move = hi_px - lo_px
    if move < MIN_MOVE:
        continue

    if lo_time > hi_time:
        direction = 'bearish'
        terminal_time, terminal_px = lo_time, lo_px
        origin_time, origin_px = hi_time, hi_px
    else:
        direction = 'bullish'
        terminal_time, terminal_px = hi_time, hi_px
        origin_time, origin_px = lo_time, lo_px

    if terminal_time > TERMINAL_CUTOFF:
        continue

    consolidation = day[(day['tmin'] > terminal_time) & (day['tmin'] < LUNCH_END)]
    if len(consolidation) < 10:
        continue

    liq_level = consolidation['high'].max() if direction == 'bearish' else consolidation['low'].min()

    sweep_window = day[(day['tmin'] >= LUNCH_END) & (day['tmin'] <= SWEEP_END)]
    if len(sweep_window) == 0:
        continue

    if direction == 'bearish':
        sweep_px = sweep_window['high'].max()
        swept = sweep_px > liq_level
    else:
        sweep_px = sweep_window['low'].min()
        swept = sweep_px < liq_level

    afternoon = day[(day['tmin'] > LUNCH_END) & (day['tmin'] <= SESSION_CLOSE)]
    if len(afternoon) == 0:
        continued, cont_px = False, None
    else:
        if direction == 'bearish':
            cont_px = afternoon['low'].min()
            continued = cont_px < terminal_px
        else:
            cont_px = afternoon['high'].max()
            continued = cont_px > terminal_px

    def fmt(m):
        return f'{int(m)//60:02d}:{int(m)%60:02d}'

    results.append({
        'date': date, 'direction': direction,
        'origin_time': fmt(origin_time), 'origin_px': round(origin_px, 1),
        'terminal_time': fmt(terminal_time), 'terminal_px': round(terminal_px, 1),
        'move': round(move, 1), 'liq_level': round(liq_level, 1),
        'swept': swept, 'sweep_px': round(sweep_px, 1),
        'continued': continued, 'cont_px': round(cont_px, 1) if cont_px is not None else None,
    })

res = pd.DataFrame(results)
print(f'\nTotal qualifying setups (>={MIN_MOVE}pt swing, terminal extreme by 12:00): {len(res)}  ({time.time()-t0:.1f}s)')
print(res['direction'].value_counts())

for d in ['bearish', 'bullish']:
    sub = res[res['direction'] == d]
    print(f'\n--- {d.upper()} ({len(sub)} setups) ---')
    if len(sub) == 0:
        continue
    print(f'  Swept in 12:30-12:40 window: {sub["swept"].sum()} / {len(sub)} ({sub["swept"].mean()*100:.1f}%)')
    swept_sub = sub[sub['swept']]
    not_swept = sub[~sub['swept']]
    if len(swept_sub):
        print(f'  Of SWEPT: continued (new extreme by 15:00) = {swept_sub["continued"].sum()}/{len(swept_sub)} ({swept_sub["continued"].mean()*100:.1f}%)')
    if len(not_swept):
        print(f'  Of NOT swept: continued anyway = {not_swept["continued"].sum()}/{len(not_swept)} ({not_swept["continued"].mean()*100:.1f}%)')
    print(f'  Baseline (all setups) continued regardless of sweep = {sub["continued"].sum()}/{len(sub)} ({sub["continued"].mean()*100:.1f}%)')

# Cross-check the seed example
seed = res[res['date'].astype(str) == '2026-08-14']
print('\n--- 2026-08-14 cross-check ---')
print(seed.to_string(index=False) if len(seed) else 'NOT FOUND')

out_path = r'C:\personalDev\ChartVisualiser\backtester\public\jp225_lunch_liquidity_sweep.csv'
res.to_csv(out_path, index=False)
print(f'\nWrote {len(res)} rows to {out_path}')
print(f'Total time: {time.time()-t0:.1f}s')
