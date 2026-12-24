"""
Find criteria that catch >=80% of waterfall days.
Uses characteristics CSV + EMA filter results.
"""
import pandas as pd, numpy as np
from pathlib import Path
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')

chars = pd.read_csv(OUT / 'jp225_wf_characteristics.csv')
wf = chars[chars['is_wf']==True]
nwf = chars[chars['is_wf']==False]
total_wf = len(wf)

print(f'Total WF days where break_2h_low triggers: {total_wf}')
print()

# ─── Single criteria recall ──────────────────────────────────────────────────
print('SINGLE CRITERIA RECALL (what % of WF days does each catch?)')
print()

single_tests = [
    ('07-09 range > 0.3%',     wf['early_range_pct'] > 0.3),
    ('07-09 range > 0.4%',     wf['early_range_pct'] > 0.4),
    ('07-09 range > 0.5%',     wf['early_range_pct'] > 0.5),
    ('07-09 range > 0.7%',     wf['early_range_pct'] > 0.7),
    ('07-09 body > 0.2%',      wf['early_body_pct'] > 0.2),
    ('07-09 body > 0.3%',      wf['early_body_pct'] > 0.3),
    ('07-09 bullish',          wf['early_bullish'] == True),
    ('07-09 bearish',          wf['early_bullish'] == False),
    ('Break before 09:30',     wf['break_time_min'] < 570),
    ('Break before 10:00',     wf['break_time_min'] < 600),
    ('Break before 11:00',     wf['break_time_min'] < 660),
    ('Break depth 60m > 0.3%', wf['break_depth_pct'] > 0.3),
    ('Break depth 60m > 0.5%', wf['break_depth_pct'] > 0.5),
    ('Break depth 60m > 0.2%', wf['break_depth_pct'] > 0.2),
    ('All bounce < 0.5%',      wf['bounce_pct'] < 0.5),
    ('All bounce < 1.0%',      wf['bounce_pct'] < 1.0),
    ('PnL 15m > 0%',           wf['first_15_pnl'] > 0),
    ('PnL 15m > 0.05%',        wf['first_15_pnl'] > 0.05),
    ('PnL 15m > 0.1%',         wf['first_15_pnl'] > 0.1),
    ('Avg 15m range > 0.15%',  wf['avg_15m_range_pct'] > 0.15),
    ('Avg 15m range > 0.2%',   wf['avg_15m_range_pct'] > 0.2),
    ('Avg 15m range > 0.25%',  wf['avg_15m_range_pct'] > 0.25),
    ('Prev session < -0.3%',   wf['prev_return'] < -0.3),
    ('Prev session < -0.5%',   wf['prev_return'] < -0.5),
    ('Prev session < -1%',     wf['prev_return'] < -1.0),
    ('Prev was WF',            wf['prev_was_wf'] == True),
    ('Gap < -0.1%',            wf['gap_pct'] < -0.1),
    ('Gap > 0.1%',             wf['gap_pct'] > 0.1),
    ('Vol ratio > 3.0',        wf['vol_ratio'] > 3.0),
    ('Vol ratio > 4.0',        wf['vol_ratio'] > 4.0),
    ('15m EMA below > 50%',    wf['pct_15m_below_ema10'] > 50),
    ('15m EMA below > 60%',    wf['pct_15m_below_ema10'] > 60),
    ('15m EMA below > 70%',    wf['pct_15m_below_ema10'] > 70),
    ('15m EMA below > 80%',    wf['pct_15m_below_ema10'] > 80),
    ('15m EMA below > 90%',    wf['pct_15m_below_ema10'] > 90),
    ('First 3 < EMA10',        wf['first_3_below_ema'] == True),
]

results = []
for name, mask in single_tests:
    recall = mask.sum() / total_wf * 100
    results.append((recall, name, 'SINGLE'))

for recall, name, _ in sorted(results, reverse=True):
    bar = '#' * int(recall / 5)
    print(f'  {recall:>5.1f}%  {bar:<20s}  {name}')

# ─── 2-criteria AND (catch both) ────────────────────────────────────────────
print('\n' + '='*80)
print('BEST 2-CRITERIA AND (must satisfy BOTH)')
print('='*80)

# Build a 2D matrix of criteria
criteria_list = [
    ('range>0.3', wf['early_range_pct']>0.3),
    ('range>0.4', wf['early_range_pct']>0.4),
    ('range>0.5', wf['early_range_pct']>0.5),
    ('break<10:00', wf['break_time_min']<600),
    ('break<09:30', wf['break_time_min']<570),
    ('depth>0.2', wf['break_depth_pct']>0.2),
    ('depth>0.3', wf['break_depth_pct']>0.3),
    ('depth>0.5', wf['break_depth_pct']>0.5),
    ('bounce<0.5', wf['bounce_pct']<0.5),
    ('bounce<1.0', wf['bounce_pct']<1.0),
    ('pnl15m>0', wf['first_15_pnl']>0),
    ('pnl15m>0.1', wf['first_15_pnl']>0.1),
    ('15m_range>0.15', wf['avg_15m_range_pct']>0.15),
    ('15m_range>0.2', wf['avg_15m_range_pct']>0.2),
    ('15m_range>0.25', wf['avg_15m_range_pct']>0.25),
    ('prev<-0.5', wf['prev_return']<-0.5),
    ('prev WF', wf['prev_was_wf']==True),
    ('bearish', wf['early_bullish']==False),
    ('bullish', wf['early_bullish']==True),
    ('gap<0', wf['gap_pct']<-0.1),
    ('gap>0', wf['gap_pct']>0.1),
    ('vol>3', wf['vol_ratio']>3),
    ('vol>4', wf['vol_ratio']>4),
    ('first3<EMA', wf['first_3_below_ema']==True),
]

and_results = []
for i in range(len(criteria_list)):
    for j in range(i+1, len(criteria_list)):
        name1, mask1 = criteria_list[i]
        name2, mask2 = criteria_list[j]
        both = mask1 & mask2
        recall = both.sum() / total_wf * 100
        and_results.append((recall, f'{name1} AND {name2}'))

for recall, name in sorted(and_results, reverse=True)[:20]:
    print(f'  {recall:>5.1f}%  {name}')

# ─── 2-criteria OR (catch either) ──────────────────────────────────────────
print('\n' + '='*80)
print('BEST 2-CRITERIA OR (satisfy EITHER)')
print('='*80)

or_results = []
for i in range(len(criteria_list)):
    for j in range(i+1, len(criteria_list)):
        name1, mask1 = criteria_list[i]
        name2, mask2 = criteria_list[j]
        either = mask1 | mask2
        recall = either.sum() / total_wf * 100
        or_results.append((recall, f'{name1} OR {name2}'))

for recall, name in sorted(or_results, reverse=True)[:20]:
    print(f'  {recall:>5.1f}%  {name}')

# ─── Available-at-entry recall ──────────────────────────────────────────────
print('\n' + '='*80)
print('AVAILABLE AT ENTRY TIME (no lookahead)')
print('='*80)

# These criteria can be evaluated at the moment of entry
entry_tests = [
    ('07-09 range > 0.3%', wf['early_range_pct']>0.3),
    ('07-09 range > 0.4%', wf['early_range_pct']>0.4),
    ('07-09 bearish', wf['early_bullish']==False),
    ('Break before 10:00', wf['break_time_min']<600),
    ('Break before 09:30', wf['break_time_min']<570),
    ('Prev WF', wf['prev_was_wf']==True),
    ('Prev down > 0.5%', wf['prev_return']<-0.5),
    ('Gap down', wf['gap_pct']<-0.1),
]

for name, mask in sorted(entry_tests, key=lambda x: x[1].sum(), reverse=True):
    recall = mask.sum() / total_wf * 100
    print(f'  {recall:>5.1f}%  {name}')

# OR combinations of entry-time criteria
print()
print('Best OR combos at entry time:')
best_recall = 0
best_entry_or = ''
for i in range(len(entry_tests)):
    for j in range(i+1, len(entry_tests)):
        either = entry_tests[i][1] | entry_tests[j][1]
        recall = either.sum() / total_wf * 100
        if recall > best_recall:
            best_recall = recall
            best_entry_or = f'{entry_tests[i][0]} OR {entry_tests[j][0]}'
        if recall >= 80:
            print(f'  {recall:>5.1f}%  {entry_tests[i][0]} OR {entry_tests[j][0]}')

# Try all 3-combinations at entry
print()
print('Best 3-way OR combos at entry time (>=80% recall):')
from itertools import combinations
for combo in combinations(range(len(entry_tests)), 3):
    masks = [entry_tests[i][1] for i in combo]
    any_of = masks[0] | masks[1] | masks[2]
    recall = any_of.sum() / total_wf * 100
    if recall >= 80:
        names = [entry_tests[i][0] for i in combo]
        print(f'  {recall:>5.1f}%  {" OR ".join(names)}')

print()
print(f'Best single entry-time criteria: {sorted(entry_tests, key=lambda x: x[1].sum(), reverse=True)[0][0]} = {sorted(entry_tests, key=lambda x: x[1].sum(), reverse=True)[0][1].sum()/total_wf*100:.0f}%')
