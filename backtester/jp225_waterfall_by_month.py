import pandas as pd
from pathlib import Path

df = pd.read_csv(r"C:\personalDev\ChartVisualiser\backtester\public\jp225_waterfall_days.csv", parse_dates=['jst_date','low_time'])
df['year'] = df['jst_date'].dt.year
df['month'] = df['jst_date'].dt.month

for y in range(2020, 2027):
    yd = df[df['year']==y]
    if len(yd) == 0: continue
    print(f'\n{"="*70}')
    print(f'  {y} — {len(yd)} large red days (mean drop {yd["intraday"].mean():.1f}%)')
    print(f'{"="*70}')
    for m in range(1, 13):
        md = yd[yd['month']==m]
        if len(md) == 0: continue
        total_days = 31 if m in (1,3,5,7,8,10,12) else 30
        if m == 2: total_days = 29
        print(f'\n  Month {m:>2d} ({len(md)} days, {len(md)/total_days*100:.0f}% of days that month):')
        print(f'    {"Date":<12s} {"Open":>8s} {"Close":>8s} {"Low":>8s} {"Intra%":>7s} {"Chg%":>7s} {"Range%":>6s} {"LowAtJST":>10s}')
        print(f'    {"-"*65}')
        for _, r in md.sort_values('jst_date').iterrows():
            lt = r['low_time']
            ls = f'{lt.hour:02.0f}:{lt.minute:02.0f}' if pd.notna(lt) else '?'
            if isinstance(lt, str):
                ls = lt
            print(f'    {r["jst_date"]} {r["open"]:>8.0f} {r["close"]:>8.0f} {r["low"]:>8.0f} '
                  f'{r["intraday"]:>+6.2f}% {r["chg_pct"]:>+6.2f}% {r["range_pct"]:>5.2f}% {ls:>10s}')
