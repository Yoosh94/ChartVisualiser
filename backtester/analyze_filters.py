import pandas as pd
from pathlib import Path

df = pd.read_csv(Path(__file__).parent / 'tradebook_trailschedule_5R.csv')
df['hr'] = df['trigger_hr'].astype(int)
df['pct_q'] = pd.qcut(df['candle_pct'], 4, labels=['Q1','Q2','Q3','Q4'])

def test(label, mask):
    sub = df[mask]
    if len(sub) < 5: return
    w = (sub['pnl_5r'] > 0).sum()
    print(f'{label:>50s}: {len(sub):>4d} trades  WR={w/len(sub)*100:>5.1f}%  '
          f'Total={sub["pnl_5r"].sum():>+7.1f}R  Avg={sub["pnl_5r"].mean():>+7.3f}R  '
          f'TPs={(sub["tp_hit"]).sum():>3d}')

print('=== EMA TOUCH + LARGE CANDLE + VARIOUS HOURS ===')
for hrs in [(9,10), (9,11), (9,12), (9,13), (9,14)]:
    for q in ['Q4', 'Q3', 'Q4']:
        mask = df['touched_ema'] & df['hr'].between(hrs[0], hrs[1]) & (df['pct_q'] == q)
        test(f'hr {hrs[0]}-{hrs[1]} {q} + EMA', mask)

print()
print('=== ONLY LARGE CANDLES (Q4) + VARIOUS ===')
for hrs in [(9,10), (9,11), (9,12), (9,14)]:
    for ema in [True, False]:
        mask = (df['pct_q'] == 'Q4') & df['hr'].between(hrs[0], hrs[1])
        if ema: mask = mask & df['touched_ema']
        ema_lbl = '+EMA' if ema else 'all'
        test(f'hr {hrs[0]}-{hrs[1]} Q4 {ema_lbl}', mask)

print()
print('=== EMA TOUCH ONLY, NO HOUR RESTRICTION ===')
test('EMA touch all hours', df['touched_ema'])
for q in ['Q4', 'Q3', 'Q2', 'Q1']:
    test(f'EMA touch + {q} candles', df['touched_ema'] & (df['pct_q'] == q))

print()
print('=== MULTI-FACTOR SWEET SPOT ===')
# Low_to_ema < 0 means the low crossed below EMA (deeper touch)
for hrs in [(9,10), (9,11), (9,12), (9,14)]:
    for q in ['Q4']:
        for lt in [True, False]:
            mask = df['hr'].between(hrs[0], hrs[1]) & (df['pct_q'] == q) & df['touched_ema']
            if lt: mask = mask & (df['low_to_ema'] < 0)
            lbl = f'hr {hrs[0]}-{hrs[1]} Q4 EMA'
            if lt: lbl += ' low<EMA'
            test(lbl, mask)

print()
print('=== LOW BELOW EMA (low_to_ema < 0) ===')
for hrs in [(9,10), (9,11), (9,12), (9,14)]:
    for q in ['Q4', None]:
        mask = (df['low_to_ema'] < 0) & df['hr'].between(hrs[0], hrs[1])
        if q: mask = mask & (df['pct_q'] == q)
        lbl = f'hr {hrs[0]}-{hrs[1]} low<EMA' + (f' {q}' if q else '')
        test(lbl, mask)

print()
print('=== TOP COMBOS SORTED BY TOTAL PNL ===')
results = []
for hr_start in range(9, 16):
    for hr_end in range(hr_start, min(hr_start+3, 24)):
        for ema in [True, False]:
            for q in [None, 'Q4', 'Q3']:
                mask = df['hr'].between(hr_start, hr_end)
                if ema: mask = mask & df['touched_ema']
                if q: mask = mask & (df['pct_q'] == q)
                sub = df[mask]
                if len(sub) < 30: continue
                w = (sub['pnl_5r'] > 0).sum()
                results.append({
                    'filter': f'hr{hr_start}-{hr_end}' + (' EMA' if ema else '') + (f' {q}' if q else ''),
                    'trades': len(sub),
                    'wr': w/len(sub)*100,
                    'total': sub['pnl_5r'].sum(),
                    'avg': sub['pnl_5r'].mean(),
                })
results.sort(key=lambda r: r['total'], reverse=True)
for r in results[:20]:
    print(f'  {r["filter"]:>35s}: {r["trades"]:>4d} trades  WR={r["wr"]:>5.1f}%  Total={r["total"]:>+8.1f}R  Avg={r["avg"]:>+7.3f}R')
