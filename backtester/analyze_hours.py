import pandas as pd
from pathlib import Path

df = pd.read_csv(Path(__file__).parent / 'tradebook_trailschedule_5R.csv')
df['hr'] = df['trigger_hr'].astype(int)

print('=== PNL BY HOUR (sorted by total PnL, worst first) ===')
hours = df.groupby('hr').agg(
    cnt=('pnl_5r','count'),
    total=('pnl_5r','sum'),
    wr=('pnl_5r', lambda x: (x>0).mean()),
)
hours = hours.sort_values('total').reset_index()
for _, row in hours.iterrows():
    sub = df[df['hr']==int(row['hr'])]
    sub_loss = sub[sub['pnl_5r']<=0]
    avg_loss = sub_loss['pnl_5r'].mean()
    med_hold = sub_loss['mins_in_trade'].median()
    print(f'  hr{int(row["hr"]):>2d}: cnt={int(row["cnt"]):>4d}  WR={row["wr"]*100:>5.1f}%  Total={row["total"]:>+7.1f}R  loss_med_hold={med_hold:>3.0f}m')

print()

def test(label, mask):
    sub = df[mask]
    if len(sub) == 0:
        print(f'{label:>45s}: 0 trades')
        return
    w = (sub['pnl_5r'] > 0).sum()
    print(f'{label:>45s}: {len(sub):>4d} trades  WR={w/len(sub)*100:>5.1f}%  Total={sub["pnl_5r"].sum():>+7.1f}R  Avg={sub["pnl_5r"].mean():>+7.3f}R')

print('=== PROGRESSIVE FILTERING (drop worst hours) ===')
remaining = df.copy()
for hr in [22, 20, 15, 21, 19]:
    remaining = remaining[remaining['hr'] != hr]
    w = (remaining['pnl_5r'] > 0).sum()
    print(f'  Drop hr{hr:>2d}: trades={len(remaining):>4d}  WR={w/len(remaining)*100:>5.1f}%  Total={remaining["pnl_5r"].sum():>+7.1f}R')

print()
test('All hours', df.index.notna())
test('09-14 only', df['hr'].between(9, 14))
test('09-12 only', df['hr'].between(9, 12))
test('09-14 + EMA touch', df['hr'].between(9, 14) & df['touched_ema'])
test('09-12 + EMA touch', df['hr'].between(9, 12) & df['touched_ema'])
test('09-11 only', df['hr'].between(9, 11))
test('09-11 + EMA touch', df['hr'].between(9, 11) & df['touched_ema'])
test('09 only', df['hr'] == 9)
test('09 + EMA touch', (df['hr'] == 9) & df['touched_ema'])

print()
mask = ~df['hr'].isin([15, 19, 20, 21, 22])
test('Drop hours 15,19-22', mask)
test('+ EMA touch', mask & df['touched_ema'])

mask2 = ~df['hr'].isin([15, 20, 21, 22])
test('Drop hours 15,20-22', mask2)
test('+ EMA touch', mask2 & df['touched_ema'])
