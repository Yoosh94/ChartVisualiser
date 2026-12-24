import pandas as pd
df = pd.read_csv(r'C:\personalDev\ChartVisualiser\backtester\tradebook_trailschedule_5R.csv')

losses = df[df['pnl_5r'] <= 0]
print(f'Total losses: {len(losses)}')
print(f'Unique pnl_5r values in losses: {sorted(losses["pnl_5r"].unique())}')
print()
print('Loss value counts:')
vc = losses['pnl_5r'].value_counts().sort_index()
for v, c in vc.items():
    print(f'  {v:+.2f}R: {c} trades')

wins = df[df['pnl_5r'] > 0]
print(f'\nTotal wins: {len(wins)}')
print(f'Unique pnl_5r values in wins ({len(wins["pnl_5r"].unique())} unique):')
wvc = wins['pnl_5r'].value_counts().sort_index()
for v, c in wvc.items():
    print(f'  {v:+.2f}R: {c} trades')

print(f'\npnl_5r summary:')
print(df['pnl_5r'].describe())

print(f'\nCross-tab: stopped vs tp_hit')
ct = pd.crosstab(df['stopped'], df['tp_hit'])
print(ct)

print(f'\nStopped=True, tp_hit=False (stop hit but never hit 5R):')
subset = df[(df['stopped'] == True) & (df['tp_hit'] == False)]
print(f'Count: {len(subset)}')
print(f'pnl_r values: {sorted(subset["pnl_r"].unique())}')
print(f'pnl_5r values: {sorted(subset["pnl_5r"].unique())}')

print(f'\nStopped=False, tp_hit=True (never hit stop but hit 5R+):')
subset2 = df[(df['stopped'] == False) & (df['tp_hit'] == True)]
print(f'Count: {len(subset2)}')
print(f'Sample pnl_r: {sorted(subset2["pnl_r"].unique())[:20]}')

print(f'\nStopped=False, tp_hit=False (session-end exit, never hit 5R):')
subset3 = df[(df['stopped'] == False) & (df['tp_hit'] == False)]
print(f'Count: {len(subset3)}')
print(f'pnl_r values: {sorted(subset3["pnl_r"].unique())}')
print(f'pnl_5r values: {sorted(subset3["pnl_5r"].unique())}')

