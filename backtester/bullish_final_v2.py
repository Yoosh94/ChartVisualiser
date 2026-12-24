"""
Bullish FINAL — correct exits, year-by-year, Excel export.
Entry: break above Asia high (07:00-09:00) after 09:00.
Best exits from previous run: profit targets, RR targets, trail.
"""
import pandas as pd, numpy as np, time, sys, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')
sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
t0 = time.time()

print('Loading...', flush=True)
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
data['session_date'] = data['jst_date'].astype(object)
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)

# Adjusted minutes (handle rollover past midnight)
data['jst_min_fe'] = data['jst_min'].astype(float)
for sd, grp in data.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    if roll.any():
        data.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440

T07, T09 = 420, 540

print('Building entries...', flush=True)
# Find all break_asia_high entries with pre-09:00 data
entries = []  # (sd, session_date, entry_time, entry_price, post_data)
for sd, grp in data.groupby('session_date'):
    sc = grp.sort_values('jst_min_fe').reset_index(drop=True)
    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(asia) < 3: continue
    asia_high = asia['high'].max()
    trigger = sc[(sc['jst_min']>=T09)&(sc['high']>asia_high)]
    if len(trigger) == 0: continue
    eidx = trigger.index[0]
    ep = trigger.iloc[0].open
    entries.append({'sd':sd, 'eidx':eidx, 'ep':ep, 'sc':sc})
print(f'{len(entries)} entries', flush=True)

# ─── Compute PnL for each exit/stop combo ────────────────────────────
EXITS = [
    ('profit_0_5', 'profit', 0.5), ('profit_1_0', 'profit', 1.0),
    ('profit_1_5', 'profit', 1.5), ('profit_2_0', 'profit', 2.0),
    ('profit_3_0', 'profit', 3.0),
    ('trail_0_5', 'trail', 0.5), ('trail_1_0', 'trail', 1.0),
    ('trail_1_5', 'trail', 1.5), ('trail_2_0', 'trail', 2.0),
    ('trail_3_0', 'trail', 3.0),
    ('trail_1_0_nc', 'trail_nc', 1.0), ('trail_2_0_nc', 'trail_nc', 2.0),
    ('time_15h', 'time', 900), ('time_18h', 'time', 1080),
    ('time_21h', 'time', 1260), ('time_midnight', 'time', 1440),
    ('time_03am', 'time', 1620), ('time_06am', 'time', 1800),
    ('rr_1R', 'rr', 1.0), ('rr_2R', 'rr', 2.0), ('rr_3R', 'rr', 3.0),
]
STOPS = {'sl_2pct':0.98, 'sl_3pct':0.97, 'sl_1pct':0.99, 'sl_05pct':0.995}

# Store detailed results per combo
strategy_pnls = {}  # name -> list of dicts (sd, pnl)

for ent in entries:
    sd, eidx, ep, sc = ent['sd'], ent['eidx'], ent['ep'], ent['sc']
    post = sc.iloc[eidx+1:].reset_index(drop=True)
    if len(post) < 2: continue

    highs = post['high'].values; lows = post['low'].values
    closes = post['close'].values; jst_fe = post['jst_min_fe'].values
    n = len(highs)
    cum_high = np.maximum.accumulate(highs)
    cum_pullback = (cum_high - lows) / cum_high * 100

    for st_name, st_val in STOPS.items():
        sp = ep * st_val
        si = np.where(lows <= sp)[0]
        si = si[0] if len(si) > 0 else n

        for ex_name, ex_type, ex_val in EXITS:
            exit_idx = n - 1; exit_reason = 'close'

            if si < exit_idx:
                exit_idx = si; exit_reason = 'stop'

            if ex_type == 'time':
                hit = np.where(jst_fe >= float(ex_val))[0]
                if len(hit) > 0 and hit[0] < exit_idx:
                    exit_idx = hit[0]; exit_reason = 'time'

            elif ex_type == 'trail':
                hit = np.where(cum_pullback[:exit_idx+1] >= ex_val)[0]
                if len(hit) > 0 and hit[0] < exit_idx:
                    exit_idx = hit[0]; exit_reason = 'trail'

            elif ex_type == 'trail_nc':
                hit = np.where(cum_pullback >= ex_val)[0]
                if len(hit) > 0:
                    exit_idx = hit[0]; exit_reason = 'trail'
                else:
                    exit_idx = n - 1; exit_reason = 'close'

            elif ex_type == 'profit':
                tp = ep * (1 + ex_val / 100)
                hit = np.where(highs[:exit_idx+1] >= tp)[0]
                if len(hit) > 0 and hit[0] < exit_idx:
                    exit_idx = hit[0]; exit_reason = 'profit'

            elif ex_type == 'rr':
                # R = distance to stop
                r_dist = abs(ep - sp) / ep
                tp = ep * (1 + r_dist * ex_val)
                hit = np.where(highs[:exit_idx+1] >= tp)[0]
                if len(hit) > 0 and hit[0] < exit_idx:
                    exit_idx = hit[0]; exit_reason = f'{ex_val:.0f}R'

            exit_price = sp if exit_reason == 'stop' else closes[min(exit_idx, n-1)]
            pnl = (exit_price - ep) / ep * 100
            key = f'{ex_name}_{st_name}'
            if key not in strategy_pnls: strategy_pnls[key] = []
            strategy_pnls[key].append({'sd': sd, 'pnl': pnl})

print(f'Computed {len(strategy_pnls)} strategy variants', flush=True)

# ─── RESULTS ──────────────────────────────────────────────────────────
print('\n' + '='*80)
print('ALL STRATEGIES RANKED (min 200 trades)')
print('='*80)
rows = []
for name, trades in strategy_pnls.items():
    arr = np.array([t['pnl'] for t in trades])
    if len(arr) < 200: continue
    rows.append({'name':name, 'trades':len(arr), 'wr':(arr>0).mean()*100,
                 'avg':arr.mean(), 'total':arr.sum()})
df = pd.DataFrame(rows).sort_values('total', ascending=False)
for _, r in df.iterrows():
    print(f'  {r["name"]:<30s}  T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  '
          f'avg={r["avg"]:>+6.3f}%  tot={r["total"]:>+7.1f}R')

# Year-by-year for top 5
print('\n' + '='*80)
print('YEAR-BY-YEAR: TOP 5 STRATEGIES')
print('='*80)
for _, r in df.head(5).iterrows():
    trades = strategy_pnls[r['name']]
    df_t = pd.DataFrame(trades)
    df_t['year'] = pd.Series(pd.to_datetime([str(s) for s in df_t['sd']])).dt.year.values
    arr = df_t['pnl'].values
    print(f'\n{r["name"]}:')
    all_pos = True
    for yr, grp in df_t.groupby('year'):
        tot = grp['pnl'].sum()
        if tot <= 0: all_pos = False
        print(f'  {yr}: T={len(grp):>3d}  WR={(grp["pnl"]>0).mean()*100:>5.1f}%  '
              f'avg={grp["pnl"].mean():>+6.3f}%  tot={tot:>+7.1f}R')
    print(f'  TOTAL: {len(arr)} trades, {r["wr"]:.1f}% WR, {r["avg"]:+.3f}R avg, {r["total"]:+.1f}R total')
    print(f'  All years positive: {all_pos}')

# ─── BUILD EXCEL ──────────────────────────────────────────────────────
print('\nBuilding Excel...', flush=True)
try:
    import openpyxl
except ImportError:
    import subprocess
    subprocess.run([sys.executable, '-m', 'pip', 'install', 'openpyxl'], check=True)
    import openpyxl
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.chart import LineChart, Reference
from openpyxl.utils import get_column_letter

best_name = df.iloc[0]['name']
best_trades = strategy_pnls[best_name]
best_arr = np.array([t['pnl'] for t in best_trades])
best_sd = [t['sd'] for t in best_trades]

wb = Workbook()
hfont = Font(bold=True, color='FFFFFF', size=11)
hfill = PatternFill(start_color='2F5496', end_color='2F5496', fill_type='solid')
gfill = PatternFill(start_color='C6EFCE', end_color='C6EFCE', fill_type='solid')
rfill = PatternFill(start_color='FFC7CE', end_color='FFC7CE', fill_type='solid')
tborder = Border(left=Side('thin'), right=Side('thin'), top=Side('thin'), bottom=Side('thin'))

# --- Overview ---
ws = wb.create_sheet('Overview')
info = [
    ['JP225 BULLISH STRATEGY', ''],
    ['Period', 'Jan 2020 - Jul 2026'],
    ['', ''],
    ['STRATEGY', ''],
    ['Entry', 'Break above Asia high (07:00-09:00 JST) after 09:00 JST'],
    ['Direction', 'LONG'],
    ['Stop Loss', '3% below entry'],
    ['Exit', f'{best_name.replace("_"," ")}'],
    ['', ''],
    ['PERFORMANCE', ''],
    ['Total Trades', len(best_trades)],
    ['Win Rate', f'{(best_arr>0).mean()*100:.1f}%'],
    ['Avg PnL', f'{best_arr.mean():+.3f}R'],
    ['Total PnL', f'{best_arr.sum():+.1f}R'],
    ['', ''],
    ['ALL STRATEGIES (ranked by total PnL)', ''],
]

for r, row in enumerate(info, 1):
    for c, val in enumerate(row, 1):
        cell = ws.cell(row=r, column=c, value=val)
    if isinstance(row[0], str) and row[0].startswith('JP225'):
        ws.cell(row=r, column=1).font = Font(bold=True, size=14, color='2F5496')
    if isinstance(row[0], str) and (row[0].endswith('STRATEGY') or row[0].endswith('FORMANCE') or row[0] == 'ALL STRATEGIES (ranked by total PnL)'):
        ws.cell(row=r, column=1).font = Font(bold=True, size=12, color='2F5496')

r_start = len(info) + 2
for c, h in enumerate(['Strategy', 'Trades', 'Win Rate', 'Avg PnL', 'Total PnL'], 1):
    cell = ws.cell(row=r_start, column=c, value=h)
    cell.font = hfont; cell.fill = hfill; cell.border = tborder

for i, (_, rdata) in enumerate(df.iterrows(), r_start+1):
    for c, val in enumerate([rdata['name'], rdata['trades'], f'{rdata["wr"]:.1f}%',
                              f'{rdata["avg"]:+.3f}R', f'{rdata["total"]:+.1f}R'], 1):
        ws.cell(row=i, column=c, value=val).border = tborder

# --- Trades ---
ws2 = wb.create_sheet(f'Trades ({best_name[:20]})')
hdrs = ['Session Date', 'PnL (R)']
for c, h in enumerate(hdrs, 1):
    cell = ws2.cell(row=1, column=c, value=h)
    cell.font = hfont; cell.fill = hfill; cell.alignment = Alignment(horizontal='center')
    cell.border = tborder

for i, (sd, pnl) in enumerate(zip(best_sd, best_arr), 2):
    ws2.cell(row=i, column=1, value=str(sd)).border = tborder
    c = ws2.cell(row=i, column=2, value=round(float(pnl), 2))
    c.border = tborder; c.alignment = Alignment(horizontal='center')
    if pnl > 0: c.fill = gfill
    elif pnl < 0: c.fill = rfill

# PnL chart
chart = LineChart()
chart.title = f'Cumulative PnL — {best_name}'
chart.style = 10; chart.y_axis.title = 'Cumulative PnL (R)'
chart.x_axis.title = 'Trade Number'; chart.width = 30; chart.height = 15
ws2.cell(row=1, column=4, value='Cumulative')
for i, v in enumerate(np.cumsum(best_arr)):
    ws2.cell(row=i+2, column=4, value=round(float(v), 2))
data_ref = Reference(ws2, min_col=4, min_row=1, max_row=len(best_arr)+1)
chart.add_data(data_ref, titles_from_data=True)
chart.series[0].graphicalProperties.line.width = 25000
ws2.add_chart(chart, 'F2')
ws2.column_dimensions['A'].width = 18; ws2.column_dimensions['B'].width = 14

# --- Compare all strategies ---
ws3 = wb.create_sheet('All Strategies')
ws3.cell(row=1, column=1, value='All Long Strategies (sorted by total PnL)')
ws3.cell(row=1, column=1).font = Font(bold=True, size=13, color='2F5496')
hdrs3 = ['Strategy', 'Trades', 'Win Rate', 'Avg PnL', 'Total PnL', 'Exit Type', 'Stop']
for c, h in enumerate(hdrs3, 1):
    cell = ws3.cell(row=2, column=c, value=h)
    cell.font = hfont; cell.fill = hfill; cell.border = tborder
for i, (_, rdata) in enumerate(df.iterrows(), 3):
    parts = rdata['name'].rsplit('_', 1)
    stop_name = parts[1] if len(parts) > 1 else ''
    exit_name = parts[0] if len(parts) > 1 else rdata['name']
    exit_type = exit_name.split('_')[0] if '_' in exit_name else exit_name
    for c, val in enumerate([rdata['name'], rdata['trades'], f'{rdata["wr"]:.1f}%',
                              f'{rdata["avg"]:+.3f}R', f'{rdata["total"]:+.1f}R',
                              exit_type, stop_name], 1):
        cell = ws3.cell(row=i, column=c, value=val)
        cell.border = tborder; cell.alignment = Alignment(horizontal='center')

if 'Sheet' in wb.sheetnames:
    del wb['Sheet']

out_path = OUT / 'Bullish_Final.xlsx'
wb.save(str(out_path))
print(f'Saved: {out_path}')
print(f'Done. {time.time()-t0:.1f}s', flush=True)
