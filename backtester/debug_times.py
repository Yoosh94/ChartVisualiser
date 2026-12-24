import pandas as pd
df = pd.read_csv(r'C:\personalDev\ChartVisualiser\backtester\tradebook_trailschedule_5R.csv')
df['exit_time'] = pd.to_datetime(df['exit_time'])
df['entry_time'] = pd.to_datetime(df['entry_time'])
df['mins'] = (df['exit_time'] - df['entry_time']).dt.total_seconds() / 60

# -1R losses
l1 = df[df['pnl_5r'] <= 0]
print(f'-1R losses: {len(l1)}')
print(f'mins stats: median={l1["mins"].median():.0f}, mean={l1["mins"].mean():.0f}, min={l1["mins"].min():.0f}, max={l1["mins"].max():.0f}')
print()
print('First 10 -1R trades:')
for _, r in l1.head(10).iterrows():
    print(f'  entry={r["entry_time"]} exit={r["exit_time"]} mins={r["mins"]:.0f} stopped={r["stopped"]}')
print()
print('Shortest 10 -1R trades:')
for _, r in l1.nsmallest(10, 'mins').iterrows():
    print(f'  entry={r["entry_time"]} exit={r["exit_time"]} mins={r["mins"]:.0f} stopped={r["stopped"]}')

print()
print('Longest 10 -1R trades:')
for _, r in l1.nlargest(10, 'mins').iterrows():
    print(f'  entry={r["entry_time"]} exit={r["exit_time"]} mins={r["mins"]:.0f} stopped={r["stopped"]}')

# +4.5R wins
p45 = df[df['pnl_5r'] == 4.5]
print(f'\n+4.5R wins: {len(p45)}')
print(f'mins stats: median={p45["mins"].median():.0f}, mean={p45["mins"].mean():.0f}')
print()
print('Shortest 5 +4.5R trades:')
for _, r in p45.nsmallest(5, 'mins').iterrows():
    print(f'  entry={r["entry_time"]} exit={r["exit_time"]} mins={r["mins"]:.0f} stopped={r["stopped"]}')

print()
print('How many -1R trades have mins < 60?')
print(f'  mins < 60: {(l1["mins"] < 60).sum()}')
print(f'  mins < 120: {(l1["mins"] < 120).sum()}')
print(f'  mins < 500: {(l1["mins"] < 500).sum()}')
print(f'  mins >= 500: {(l1["mins"] >= 500).sum()}')
