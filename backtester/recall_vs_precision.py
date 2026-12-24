"""
Recall vs FPR: which criteria catch 80%+ WF days WITHOUT catching all non-WF?
Computes directly on wf/nwf DataFrames.
"""
import pandas as pd, numpy as np
from pathlib import Path
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
chars = pd.read_csv(OUT / 'jp225_wf_characteristics.csv')
wf = chars[chars['is_wf']==True].copy()
nwf = chars[chars['is_wf']==False].copy()
total_wf = len(wf)
total_nwf = len(nwf)

def recall_fpr(wf_cond, nwf_cond):
    """Compute recall and FPR from boolean conditions on wf and nwf."""
    r = wf_cond.sum() / total_wf * 100
    f = nwf_cond.sum() / total_nwf * 100
    return r, f

tests = [
    ('07-09 range > 0.5%',     wf['early_range_pct']>0.5,     nwf['early_range_pct']>0.5),
    ('07-09 range > 0.4%',     wf['early_range_pct']>0.4,     nwf['early_range_pct']>0.4),
    ('07-09 range > 0.3%',     wf['early_range_pct']>0.3,     nwf['early_range_pct']>0.3),
    ('07-09 range > 0.6%',     wf['early_range_pct']>0.6,     nwf['early_range_pct']>0.6),
    ('07-09 range > 0.7%',     wf['early_range_pct']>0.7,     nwf['early_range_pct']>0.7),
    ('07-09 bearish',          wf['early_bullish']==False,     nwf['early_bullish']==False),
    ('07-09 bullish',          wf['early_bullish']==True,      nwf['early_bullish']==True),
    ('Break before 09:30',     wf['break_time_min']<570,       nwf['break_time_min']<570),
    ('Break before 10:00',     wf['break_time_min']<600,       nwf['break_time_min']<600),
    ('Prev down > 0.5%',       wf['prev_return']<-0.5,         nwf['prev_return']<-0.5),
    ('Prev WF',                wf['prev_was_wf']==True,        nwf['prev_was_wf']==True),
    ('Gap down',               wf['gap_pct']<-0.1,             nwf['gap_pct']<-0.1),
    ('Depth 60m > 0.3%',       wf['break_depth_pct']>0.3,     nwf['break_depth_pct']>0.3),
    ('Depth 60m > 0.5%',       wf['break_depth_pct']>0.5,     nwf['break_depth_pct']>0.5),
    ('Depth 60m > 0.2%',       wf['break_depth_pct']>0.2,     nwf['break_depth_pct']>0.2),
    ('First 3 < EMA',          wf['first_3_below_ema']==True,  nwf['first_3_below_ema']==True),
    ('EMA > 50%',              wf['pct_15m_below_ema10']>50,   nwf['pct_15m_below_ema10']>50),
    ('EMA > 60%',              wf['pct_15m_below_ema10']>60,   nwf['pct_15m_below_ema10']>60),
    ('EMA > 70%',              wf['pct_15m_below_ema10']>70,   nwf['pct_15m_below_ema10']>70),
    ('EMA > 80%',              wf['pct_15m_below_ema10']>80,   nwf['pct_15m_below_ema10']>80),
    ('Avg 15m range > 0.15%',  wf['avg_15m_range_pct']>0.15,  nwf['avg_15m_range_pct']>0.15),
    ('Avg 15m range > 0.2%',   wf['avg_15m_range_pct']>0.2,   nwf['avg_15m_range_pct']>0.2),
    ('Avg 15m range > 0.25%',  wf['avg_15m_range_pct']>0.25,  nwf['avg_15m_range_pct']>0.25),
    ('PnL 15m > 0%',           wf['first_15_pnl']>0,           nwf['first_15_pnl']>0),
    ('PnL 15m > 0.1%',         wf['first_15_pnl']>0.1,         nwf['first_15_pnl']>0.1),
    ('Bounce < 0.5%',          wf['bounce_pct']<0.5,           nwf['bounce_pct']<0.5),
    ('Bounce < 1.0%',          wf['bounce_pct']<1.0,           nwf['bounce_pct']<1.0),
]

print(f'{"Criterion":<25s} {"Recall":>7s} {"FPR":>7s} {"Lift":>6s} {"F1":>6s} {"Hits80":>7s}')
print('-'*60)
results = []
for name, wc, nc in tests:
    r, f = recall_fpr(wc, nc)
    tp = wc.sum()
    fp = nc.sum()
    prec = tp / (tp + fp) * 100 if (tp + fp) > 0 else 0
    lift = prec / (total_wf / len(chars) * 100)
    f1 = 2 * prec * r / (prec + r) if (prec + r) > 0 else 0
    hits80 = '*' if r >= 80 else ' '
    results.append((r, f, prec, lift, f1, name, hits80))

for r, f, prec, lift, f1, name, hits80 in sorted(results, key=lambda x: x[0], reverse=True):
    print(f'{hits80} {name:<24s} {r:>6.1f}% {f:>6.1f}% {lift:>5.1f}x  {f1:>5.1f}  {hits80:>5s}')

print()
# Show only criteria that hit >=80% recall
print('--- CRITERIA WITH >=80% RECALL ---')
print(f'{"Criterion":<25s} {"Recall":>7s} {"FPR":>7s} {"Prec":>7s} {"Lift":>6s}')
print('-'*55)
for r, f, prec, lift, f1, name, hits80 in results:
    if r >= 80:
        print(f'  {name:<23s} {r:>6.1f}% {f:>6.1f}% {prec:>6.1f}% {lift:>5.1f}x')

# Best F1 (balance)
print()
print('--- BEST BY F1 (balance of recall + precision) ---')
for _, _, _, _, f1, name, _ in sorted(results, key=lambda x: x[4], reverse=True)[:10]:
    r = [x[0] for x in results if x[5]==name][0]
    f = [x[1] for x in results if x[5]==name][0]
    print(f'  {name:<23s} R={r:>5.1f}% FPR={f:>5.1f}% F1={f1:>5.1f}')
