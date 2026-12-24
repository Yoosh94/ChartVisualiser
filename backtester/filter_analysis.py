"""
Analyze WF characteristics CSV and test combined entry filters.
"""
import pandas as pd, numpy as np
from pathlib import Path

OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
df = pd.read_csv(OUT / 'jp225_wf_characteristics.csv')
wf = df[df['is_wf']==True]
nwf = df[df['is_wf']==False]

# ─── Effect sizes (no scipy) ────────────────────────────────────────────────
print('TOP DISCRIMINATORS (effect size = |diff| / pooled_std):')
features = [
    'break_depth_pct','pct_15m_below_ema10','avg_15m_range_pct',
    'early_range_pct','break_time_min','bounce_pct',
    'first_15_pnl','early_body_pct','prev_return','vol_ratio'
]
results = []
for f in features:
    wm, nm = wf[f].mean(), nwf[f].mean()
    ws, ns = wf[f].std(), nwf[f].std()
    ps = np.sqrt((ws**2+ns**2)/2)
    es = abs(wm-nm)/ps if ps>0 else 0
    results.append((es, f, wm, nm))
    print(f'  {f:<30s} es={es:.2f}  WF={wm:.4f}  nWF={nm:.4f}')

# ─── Combined filter tests ───────────────────────────────────────────────────
print('\n' + '='*100)
print('FILTER TESTS (evaluated on session_pnl = strategy PnL held to close)')
print('='*100)

tests = {
    'No filter (all days)': df,
    '07-09 range>0.4%': df[df['early_range_pct']>0.4],
    '07-09 range>0.5%': df[df['early_range_pct']>0.5],
    '07-09 bullish': df[df['early_bullish']==True],
    '07-09 bearish': df[df['early_bullish']==False],
    'break_depth>0.3%': df[df['break_depth_pct']>0.3],
    'break_depth>0.5%': df[df['break_depth_pct']>0.5],
    '15m_ema_pct>50%': df[df['pct_15m_below_ema10']>50],
    '15m_ema_pct>65%': df[df['pct_15m_below_ema10']>65],
    '15m_ema_pct>75%': df[df['pct_15m_below_ema10']>75],
    'first3_below_ema': df[df['first_3_below_ema']==True],
    'range>0.4 + bearish': df[(df['early_range_pct']>0.4)&(df['early_bullish']==False)],
    'range>0.4 + bullish': df[(df['early_range_pct']>0.4)&(df['early_bullish']==True)],
    'range>0.4 + prev_neg': df[(df['early_range_pct']>0.4)&(df['prev_return']<0)],
    'prev_return<-0.5%': df[df['prev_return']<-0.5],
    'prev_return<-1%': df[df['prev_return']<-1.0],
}

for name, grp in sorted(tests.items(), key=lambda x: x[1]['session_pnl'].mean(), reverse=True):
    if len(grp) < 10: continue
    wr = (grp['session_pnl']>0).mean()*100
    avg = grp['session_pnl'].mean()
    wf_pct = grp['is_wf'].mean()*100
    tot = grp['session_pnl'].sum()
    print(f'  {name:<30s} {len(grp):>4d} trades  WR={wr:>5.1f}%  avg={avg:>+6.2f}%  tot={tot:>+7.1f}%  WF={wf_pct:>4.0f}%')

# ─── 2-stage filter (realistic) ─────────────────────────────────────────────
print('\n' + '='*100)
print('2-STAGE FILTER — Stage 1 at entry, Stage 2 after 15-30 min')
print('Stage 1: pre-trade features only (07-09 range, direction, prior session)')
print('Stage 2: add break_depth (known within 15 min) and/or 15m EMA position')
print('='*100)

# Score based on pre-trade features only
df['pre_score'] = (
    (df['early_range_pct'] > 0.4).astype(int) +
    (df['early_bullish'] == False).astype(int) +
    (df['prev_return'] < -0.3).astype(int)
)

for score_thresh in [1, 2, 3]:
    stage1 = df[df['pre_score'] >= score_thresh]
    if len(stage1) < 10: continue
    
    # Stage 2a: + break_depth filter (known ~15-30 min after entry)
    for depth_t in [0.2, 0.3, 0.5]:
        stage2 = stage1[stage1['break_depth_pct'] > depth_t]
        if len(stage2) < 5: continue
        wr = (stage2['session_pnl']>0).mean()*100
        avg = stage2['session_pnl'].mean()
        tot = stage2['session_pnl'].sum()
        wf_pct = stage2['is_wf'].mean()*100
        print(f'  pre_score>={score_thresh} + depth>{depth_t}%:  {len(stage2):>4d} t  WR={wr:>5.1f}%  avg={avg:>+6.2f}%  tot={tot:>+7.1f}%  WF={wf_pct:>4.0f}%')
    
    # Stage 2b: + 15m EMA > 50%
    stage2b = stage1[stage1['pct_15m_below_ema10'] > 50]
    if len(stage2b) > 5:
        wr = (stage2b['session_pnl']>0).mean()*100
        avg = stage2b['session_pnl'].mean()
        tot = stage2b['session_pnl'].sum()
        wf_pct = stage2b['is_wf'].mean()*100
        print(f'  pre_score>={score_thresh} + ema>50%:     {len(stage2b):>4d} t  WR={wr:>5.1f}%  avg={avg:>+6.2f}%  tot={tot:>+7.1f}%  WF={wf_pct:>4.0f}%')

# ─── Stage 2 only (no pre-trade filter) ──────────────────────────────────────
print('\n--- Stage 2 alone (no pre-filter) ---')
for feat_name, feat_col, thresh in [
    ('depth>0.3%', 'break_depth_pct', 0.3),
    ('depth>0.5%', 'break_depth_pct', 0.5),
    ('ema>50%', 'pct_15m_below_ema10', 50),
    ('ema>75%', 'pct_15m_below_ema10', 75),
    ('first3 below ema', 'first_3_below_ema', 0.5),
]:
    if feat_col == 'first_3_below_ema':
        grp = df[df[feat_col]==True]
    else:
        grp = df[df[feat_col] > thresh]
    if len(grp) < 5: continue
    wr = (grp['session_pnl']>0).mean()*100
    avg = grp['session_pnl'].mean()
    tot = grp['session_pnl'].sum()
    wf_pct = grp['is_wf'].mean()*100
    print(f'  {feat_name:<20s} {len(grp):>4d} t  WR={wr:>5.1f}%  avg={avg:>+6.2f}%  tot={tot:>+7.1f}%  WF={wf_pct:>4.0f}%')

# ─── Best realistic combo ────────────────────────────────────────────────────
print('\n' + '='*100)
print('BEST REALISTIC FILTERS')
print('Must be known within 15-30 min of entry (depth OR first 3 ema)')
print('='*100)

# Deep dive on the most promising filter:
# "break_depth > 0.3% within 60 min of break" (known quickly)
print('\nDepth-based strategy performance per year:')
for y in range(2020, 2027):
    sub = df[(df['break_depth_pct'] > 0.3) & (df['sd'].str.startswith(str(y)))]
    if len(sub) < 5: continue
    wr = (sub['session_pnl']>0).mean()*100
    avg = sub['session_pnl'].mean()
    tot = sub['session_pnl'].sum()
    wf_pct = sub['is_wf'].mean()*100
    print(f'  {y}: {len(sub):>4d} t  WR={wr:>5.1f}%  avg={avg:>+6.2f}%  tot={tot:>+7.1f}%  WF={wf_pct:>4.0f}%')

# Compare: on non-WF days where depth>0.3%, what happens?
print('\nNon-WF days where depth>0.3% — what went wrong?')
bad = nwf[nwf['break_depth_pct']>0.3].sort_values('session_pnl')
print(f'  Total: {len(bad)} days')
print(f'  Avg PnL: {bad["session_pnl"].mean():.2f}%')
print(f'  WR: {(bad["session_pnl"]>0).mean()*100:.1f}%')
if len(bad) > 0:
    print(f'  Avg depth: {bad["break_depth_pct"].mean():.3f}%')
    print(f'  Avg 15m EMA%: {bad["pct_15m_below_ema10"].mean():.1f}%')
    print(f'  Avg bounce: {bad["bounce_pct"].mean():.3f}%')
    print(f'  Bottom 5 worst:')
    for _, r in bad.head(5).iterrows():
        print(f'    {r["sd"]} pnl={r["session_pnl"]:.2f}% depth={r["break_depth_pct"]:.3f}% ema={r["pct_15m_below_ema10"]:.0f}% bounce={r["bounce_pct"]:.3f}%')
