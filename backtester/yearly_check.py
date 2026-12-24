"""Year-by-year breakdown of the best combos"""
import pandas as pd
from pathlib import Path
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
df = pd.read_csv(OUT / 'jp225_stop_tests.csv')

for combo_name, f, s in [
    ('ema5_5of5 / sl_1pct (BEST)', 'ema5_5of5', 'sl_1pct'),
    ('ema5_5of5 / sl_high (your idea)', 'ema5_5of5', 'sl_high'),
    ('no_filter / sl_3pct (baseline)', 'no_filter', 'sl_3pct'),
]:
    win = df[(df['filter']==f)&(df['stop']==s)].copy()
    win['year'] = win['sd'].str[:4]
    print(f'\n=== {combo_name} ===')
    wf_total = 0; nwf_total = 0
    for y in sorted(win['year'].unique()):
        sub = win[win['year']==y]
        wf = sub[sub['is_wf']==True]
        nwf = sub[sub['is_wf']==False]
        wr = (sub['pnl']>0).mean()*100
        avg = sub['pnl'].mean()
        tot = sub['pnl'].sum()
        wf_tot = wf['pnl'].sum() if len(wf)>0 else 0
        nwf_avg = nwf['pnl'].mean() if len(nwf)>0 else 0
        nwf_tot = nwf['pnl'].sum() if len(nwf)>0 else 0
        wf_total += wf_tot; nwf_total += nwf_tot
        print(f'  {y}: {len(sub):>3d} t  WR={wr:>5.1f}%  avg={avg:>+6.2f}%  tot={tot:>+7.1f}%  '
              f'WF={len(wf)}t(wr={(wf["pnl"]>0).mean()*100 if len(wf)>0 else 0:.0f}% tot={wf_tot:+.1f})  '
              f'nWF={len(nwf)}t(avg={nwf_avg:+.2f} tot={nwf_tot:+.1f})')
    print(f'  TOTAL: {len(win)}t  WR={(win["pnl"]>0).mean()*100:.1f}%  avg={win["pnl"].mean():+.2f}%  tot={win["pnl"].sum():+.1f}%')
    print(f'  WF total: {wf_total:+.1f}% | nWF total: {nwf_total:+.1f}% | net: {wf_total+nwf_total:+.1f}%')
