"""
Characterize what distinguishes waterfall days from non-waterfall days
when break_2h_low triggers.
"""

import pandas as pd, numpy as np, time
from pathlib import Path
from datetime import timedelta
import sys; sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
t0 = time.time()

print('Loading 1-min data...', flush=True)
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
data['jst_hour'] = data['jst'].dt.hour
data['jst_min'] = data['jst'].dt.hour * 60 + data['jst'].dt.minute
data['jst_date'] = data['jst'].dt.date
data['session_date'] = data['jst_date']
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)
print(f'  {len(data):,} rows, {time.time()-t0:.1f}s', flush=True)

# Build 15-min candles
print('Building 15-min candles...', flush=True)
t1 = time.time()
data_15m = data.copy()
data_15m['time_15m'] = data_15m['time'].dt.floor('15min')
c15 = data_15m.groupby('time_15m').agg(
    open=('open','first'), high=('high','max'), low=('low','min'),
    close=('close','last'), volume=('volume','sum')
).reset_index().sort_values('time_15m').reset_index(drop=True)
c15['jst'] = c15['time_15m'] + timedelta(hours=9)

# 10 EMA on 15-min
ema_span = 10
c15['ema10'] = c15['close'].ewm(span=ema_span, adjust=False).mean()
c15['above_ema'] = c15['close'] > c15['ema10']

# Tag each 15m candle with its session
c15['jst_hour'] = c15['jst'].dt.hour
c15['jst_min'] = c15['jst'].dt.hour * 60 + c15['jst'].dt.minute
c15['jst_date'] = c15['jst'].dt.date
c15['session_date'] = c15['jst_date']
c15.loc[c15['jst_hour'] < 7, 'session_date'] = c15['jst_date'] - timedelta(days=1)

# Rollover handling for 15m sessions
c15['jst_min_adj'] = c15['jst_min'].astype(float)
for sd, grp in c15.groupby('session_date'):
    grp = grp.sort_values('jst')
    roll = grp['jst_min'].diff() < -500
    if roll.any():
        c15.loc[grp.index, 'jst_min_adj'] = grp['jst_min_adj'] + roll.cumsum() * 1440

print(f'  {len(c15)} 15m candles, {time.time()-t1:.1f}s', flush=True)

# Sessions (1-min) with rollover-adjusted minutes
sessions_1m = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    grp['jst_min_adj'] = grp['jst_min'].astype(float)
    roll = grp['jst_min'].diff() < -500
    if roll.any():
        grp['jst_min_adj'] += roll.cumsum() * 1440
    sessions_1m[sd] = grp

# Load WF dates
wf = pd.read_excel(OUT / 'jp225_waterfall_analysis.xlsx', sheet_name='Waterfall Days')
wf_dates = set(pd.to_datetime(d).date() for d in wf['Date'])

T07, T09 = 420, 540

print('Analyzing each session where break_2h_low triggers...', flush=True)

records = []
for sd in sorted(sessions_1m.keys()):
    sc = sessions_1m[sd]
    is_wf = sd in wf_dates
    
    # ── 07-09 candle ──
    early = sc[(sc['jst_min'] >= T07) & (sc['jst_min'] < T09)]
    if len(early) == 0: continue
    early_low = early['low'].min()
    early_high = early['high'].max()
    early_open = early.iloc[0]['open']
    early_close = early.iloc[-1]['close']
    early_range_pct = (early_high - early_low) / early_low * 100
    early_body_pct = abs(early_close - early_open) / early_open * 100
    early_is_bullish = early_close > early_open
    
    # ── Entry: break below early low after 09:00 ──
    trigger = sc[(sc['jst_min'] >= T09) & (sc['low'] < early_low)]
    if len(trigger) == 0: continue
    eidx = trigger.index[0]
    ep = sc.loc[eidx, 'close']
    break_jst = sc.loc[eidx, 'jst']
    break_time_min = sc.loc[eidx, 'jst_min']
    
    # ── Post-break ──
    post = sc.iloc[eidx+1:]
    if len(post) < 5: continue
    
    # ── Get 15m candles for this session ──
    c15_sesh = c15[c15['session_date'] == sd].sort_values('jst').reset_index(drop=True)
    
    # ── Context: prior session return ──
    sd_dt = pd.Timestamp(sd)
    prev_sd = None
    all_keys_sorted = sorted(sessions_1m.keys())
    idx = all_keys_sorted.index(sd)
    if idx > 0:
        prev_sd = all_keys_sorted[idx - 1]
    if prev_sd and prev_sd in sessions_1m:
        prev_sc = sessions_1m[prev_sd]
        prev_return = (prev_sc.iloc[-1]['close'] - prev_sc.iloc[0]['open']) / prev_sc.iloc[0]['open'] * 100
    else:
        prev_return = 0
    
    prev_was_wf = prev_sd in wf_dates if prev_sd else False
    
    # ── Post-break characteristics (first 60 min) ──
    post_60m = post[post['jst_min_adj'] < post.iloc[0]['jst_min_adj'] + 60]
    if len(post_60m) > 0:
        post_low = post_60m['low'].min()
        post_high = post_60m['high'].max()
        break_depth_pct = (early_low - post_low) / early_low * 100  # how far below break level
        bounce_pct = (post_high - post_low) / post_low * 100  # bounce from low
        first_15_close = post_60m.iloc[min(14, len(post_60m)-1)]['close']
        first_15_pnl = (ep - first_15_close) / ep * 100  # pnl after ~15 min
    else:
        break_depth_pct = 0
        bounce_pct = 0
        first_15_close = ep
        first_15_pnl = 0
    
    # ── Candle speed: avg 15m range after break ──
    c15_post = c15_sesh[c15_sesh['jst'] >= break_jst]
    if len(c15_post) > 0:
        avg_15m_range = (c15_post['high'] - c15_post['low']).mean() / c15_post['low'].mean() * 100
        c15_count = len(c15_post)
        # Are all 15m candles below 10 EMA?
        all_below_ema = c15_post['above_ema'].sum() == 0  # if sum of above_ema is 0, none are above
        pct_below_ema = (1 - c15_post['above_ema'].mean()) * 100
        first_3_below_ema = c15_post.head(3)['above_ema'].sum() == 0
    else:
        avg_15m_range = 0
        c15_count = 0
        all_below_ema = False
        pct_below_ema = 0
        first_3_below_ema = False
    
    # ── Volume spike ──
    early_vol = early['volume'].sum()
    post_60m_vol = post_60m['volume'].sum() if len(post_60m) > 0 else 0
    vol_ratio = post_60m_vol / early_vol if early_vol > 0 else 0
    
    # ── Gap ──
    gap_pct = (early_open - sc.iloc[0]['open']) / sc.iloc[0]['open'] * 100 if not sc.empty else 0
    
    # ── Session result ──
    close_price = sc.iloc[-1]['close']
    session_pnl = (ep - close_price) / ep * 100  # strategy pnl if held to close
    
    records.append({
        'sd': sd, 'is_wf': is_wf,
        'early_range_pct': round(early_range_pct, 3),
        'early_body_pct': round(early_body_pct, 3),
        'early_bullish': early_is_bullish,
        'early_open': round(early_open, 1),
        'early_low': round(early_low, 1),
        'break_time_min': break_time_min,
        'entry_price': round(ep, 1),
        'prev_return': round(prev_return, 2),
        'prev_was_wf': prev_was_wf,
        'gap_pct': round(gap_pct, 2),
        # Post-break momentum
        'break_depth_pct': round(break_depth_pct, 3),
        'bounce_pct': round(bounce_pct, 3),
        'first_15_pnl': round(first_15_pnl, 2),
        # 15m EMA
        'all_15m_below_ema10': all_below_ema,
        'pct_15m_below_ema10': round(pct_below_ema, 1),
        'first_3_below_ema': first_3_below_ema,
        'avg_15m_range_pct': round(avg_15m_range, 3),
        'c15_count': c15_count,
        # Volume
        'vol_ratio': round(vol_ratio, 2),
        # Result
        'session_pnl': round(session_pnl, 2),
    })

df = pd.DataFrame(records)
print(f'  {len(df)} sessions analyzed ({time.time()-t0:.1f}s)', flush=True)
print(f'  WF: {df["is_wf"].sum()} | non-WF: {(~df["is_wf"]).sum()}', flush=True)

# ─── Comparison ──────────────────────────────────────────────────────────────
print('\n' + '='*100)
print('CHARACTERISTIC COMPARISON: Waterfall vs Non-Waterfall days')
print('(where break_2h_low triggers)')
print('='*100)

wf = df[df['is_wf']==True]
nwf = df[df['is_wf']==False]

features = [
    ('early_range_pct',     '07-09 Range %'),
    ('early_body_pct',      '07-09 Body %'),
    ('break_time_min',      'Break time (JST min)'),
    ('break_depth_pct',     'Break depth % (60m)'),
    ('bounce_pct',          'Bounce % from low (60m)'),
    ('first_15_pnl',        'PnL after 15m %'),
    ('avg_15m_range_pct',   'Avg 15m range % (post-break)'),
    ('gap_pct',             'Gap from prev close %'),
    ('prev_return',         'Prior session return %'),
    ('vol_ratio',           'Volume ratio (post-break / 07-09)'),
    ('pct_15m_below_ema10', '% 15m candles below 10 EMA'),
    ('session_pnl',         'Session PnL % (held to close)'),
]

print(f'{"Feature":<30s} {"WF mean":>10s} {"nWF mean":>10s} {"Diff":>10s} {"WF>nWF?":>10s}')
print('-'*70)
for col, label in features:
    wf_m = wf[col].mean() if col in wf.columns else 0
    nwf_m = nwf[col].mean() if col in nwf.columns else 0
    diff = wf_m - nwf_m
    better = 'YES' if (col != 'bounce_pct' and diff > 0) or (col == 'bounce_pct' and diff < 0) else 'no'
    # For bounce_pct: we expect WF to have LESS bounce (no recovery)
    # For break_depth_pct: WF should have MORE depth
    # For vol_ratio: WF should have MORE volume
    print(f'{label:<30s} {wf_m:>10.3f} {nwf_m:>10.3f} {diff:>+10.3f} {better:>10s}')

# Categorical features
print('\n--- Categorical features ---')
for col, label in [('early_bullish','07-09 Bullish'), ('all_15m_below_ema10','All 15m < EMA10'),
                    ('first_3_below_ema','First 3 < EMA10'), ('prev_was_wf','Prior was WF')]:
    wf_pct = wf[col].mean() * 100
    nwf_pct = nwf[col].mean() * 100
    print(f'{label:<25s} WF: {wf_pct:>5.1f}%  nWF: {nwf_pct:>5.1f}%  diff: {wf_pct-nwf_pct:>+5.1f}%')

# ─── Most discriminating features ────────────────────────────────────────────
print('\n' + '='*100)
print('TOP DISCRIMINATING FEATURES (by absolute z-score difference)')
print('='*100)

diffs = []
for col, label in features:
    vals = df[col].dropna()
    if len(vals) < 10: continue
    # Scale by pooled std
    wf_std = wf[col].std()
    nwf_std = nwf[col].std()
    pooled_std = np.sqrt((wf_std**2 + nwf_std**2) / 2) if wf_std > 0 and nwf_std > 0 else 1
    if pooled_std == 0: continue
    effect_size = abs(wf[col].mean() - nwf[col].mean()) / pooled_std
    diffs.append((effect_size, label, col))

for es, label, col in sorted(diffs, reverse=True)[:10]:
    print(f'  {label:<30s} effect_size={es:>6.2f}  '
          f'WF={wf[col].mean():>8.3f}  nWF={nwf[col].mean():>8.3f}')

# ─── Distribution summaries ──────────────────────────────────────────────────
print('\n' + '='*100)
print('DISTRIBUTION: Break time (JST hour.min)')
print('='*100)
for label, grp in [('WF days', wf), ('non-WF days', nwf)]:
    times = grp['break_time_min']
    if len(times) == 0: continue
    bins = [(540,600,'09:00-10:00'), (600,660,'10:00-11:00'), (660,720,'11:00-12:00'),
            (720,780,'12:00-13:00'), (780,900,'13:00-15:00'), (900,1440,'15:00+')]
    print(f'  {label}:')
    for lo, hi, lbl in bins:
        cnt = ((times >= lo) & (times < hi)).sum()
        print(f'    {lbl}: {cnt:>4d} ({cnt/len(times)*100:>4.1f}%)')
    print(f'    Total: {len(times)}')

print('\n' + '='*100)
print('DISTRIBUTION: 15m EMA Position (pct of post-break candles below 10 EMA)')
print('='*100)
for label, grp in [('WF days', wf), ('non-WF days', nwf)]:
    pcts = grp['pct_15m_below_ema10']
    if len(pcts) == 0: continue
    bins = [(0,25,'0-25%'), (25,50,'25-50%'), (50,75,'50-75%'), (75,90,'75-90%'), (90,100,'90-100%'), (100,101,'100%')]
    print(f'  {label}:')
    for lo, hi, lbl in bins:
        cnt = ((pcts >= lo) & (pcts < hi)).sum()
        print(f'    {lbl}: {cnt:>4d} ({cnt/len(pcts)*100:>4.1f}%)')

# ─── Test: All-below-EMA as filter ──────────────────────────────────────────
print('\n' + '='*100)
print('HYPOTHESIS: "all 15m candles after break are below 10 EMA" as filter')
print('='*100)
for feat, fname in [('all_15m_below_ema10', 'All below EMA10'), ('first_3_below_ema', 'First 3 below EMA10'),
                    ('pct_15m_below_ema10', '% below EMA10 > 90')]:
    if feat == 'pct_15m_below_ema10':
        filtered = df[df[feat] > 90]
    else:
        filtered = df[df[feat] == True]
    
    f_wf = filtered['is_wf'].sum()
    f_nwf = (~filtered['is_wf']).sum()
    f_wf_rate = f_wf / len(filtered) * 100 if len(filtered) > 0 else 0
    f_wr = (filtered['session_pnl'] > 0).sum() / len(filtered) * 100 if len(filtered) > 0 else 0
    f_avg = filtered['session_pnl'].mean() if len(filtered) > 0 else 0
    
    print(f'  {fname:<20s} {len(filtered):>4d} trades, '
          f'{f_wf_rate:>4.0f}% are WF days, '
          f'WR={f_wr:>5.1f}%, '
          f'avg PnL={f_avg:>+6.2f}%')

    # Also show combo with bullish filter
    f2 = filtered[filtered['early_bullish'] == True] if len(filtered) > 0 else filtered
    if len(f2) > 0 and len(f2) < len(filtered):
        f2_wr = (f2['session_pnl'] > 0).sum() / len(f2) * 100
        f2_avg = f2['session_pnl'].mean()
        f2_wf = f2['is_wf'].sum() / len(f2) * 100
        print(f'    + bullish: {len(f2):>4d} trades, '
              f'{f2_wf:>4.0f}% WF, WR={f2_wr:>5.1f}%, avg={f2_avg:>+6.2f}%')

print(f'\nDone. {time.time()-t0:.1f}s', flush=True)

# Save
df.to_csv(OUT / 'jp225_wf_characteristics.csv', index=False)
print('Saved to jp225_wf_characteristics.csv', flush=True)
