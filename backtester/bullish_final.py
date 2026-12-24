"""
Bullish final — correct timing (no look-ahead), best combos, Excel export.
"""
import pandas as pd, numpy as np, time, sys, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')
sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
t0 = time.time()

print('Loading data...', flush=True)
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
data['15m_key'] = data['jst'].dt.floor('15min')

# 15m candles
c15 = data.groupby(['session_date','15m_key']).agg(
    jst=('jst','first'), open=('open','first'),
    high=('high','max'), low=('low','min'),
    close=('close','last'), volume=('volume','sum'),
).reset_index()
c15['jst_min'] = c15['jst'].dt.hour * 60 + c15['jst'].dt.minute
for sd, grp in c15.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    c15.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440
for span in [5, 10, 20]:
    c15[f'ema{span}'] = c15.groupby('session_date')['close'].transform(
        lambda x: x.ewm(span=span, adjust=False).mean())

print(f'  {len(c15):,} 15m candles', flush=True)

# Sessions
sessions = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    grp['jst_min_fe'] = grp['jst_min'].values.astype(float)
    rollover = np.diff(grp['jst_min'].values, prepend=grp['jst_min'].values[0]) < -500
    if rollover.any():
        grp['jst_min_fe'] += np.cumsum(rollover) * 1440
    sessions[sd] = grp
print(f'  {len(sessions)} sessions', flush=True)

T07, T09, T0930, T0945, T10, T12 = 420, 540, 570, 585, 600, 720

def get_c30(sc):
    """09:00-09:30 candle data"""
    c = sc[(sc['jst_min']>=540)&(sc['jst_min']<570)]
    return c if len(c) >= 3 else None

def get_5x15(sc, sd, n=5):
    """First n 15m candles starting at 09:00"""
    sc15 = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    return sc15[sc15['jst_min_fe'] >= T09].head(n)

# ─── ENTRY: at 09:30 (after checking first 30-min candle) ────────────
def entry_at_0930(sc, sd):
    """Enter at 09:30 close if first 30-min candle is bullish"""
    c30 = get_c30(sc)
    if c30 is None: return None, None
    c30_bull = c30.iloc[-1].close > c30.iloc[0].open
    c30_range = (c30['high'].max() - c30['low'].min()) / c30.iloc[0].open * 100
    if not c30_bull: return None, None
    ep = c30.iloc[-1].close  # enter at 09:30 close
    return 570, ep  # 09:30 in minutes

def entry_at_0930_wide(sc, sd):
    """Enter at 09:30 if first 30-min bullish AND range >= 0.3%"""
    c30 = get_c30(sc)
    if c30 is None: return None, None
    c30_bull = c30.iloc[-1].close > c30.iloc[0].open
    c30_range = (c30['high'].max() - c30['low'].min()) / c30.iloc[0].open * 100
    if not c30_bull or c30_range < 0.3: return None, None
    ep = c30.iloc[-1].close
    return 570, ep

# ─── ENTRY: at 09:45 (after checking first 3 15m candles above EMA10) ─
def entry_at_0945_ema3(sc, sd):
    """Enter at 09:45 if first 3 15m candles all above EMA10"""
    sc15 = get_5x15(sc, sd, 3)
    if len(sc15) < 3: return None, None
    if (sc15['close'] > sc15['ema10']).all():
        ep = sc15.iloc[-1].close
        return 585, ep
    return None, None

def entry_at_0945_ema5(sc, sd):
    """Enter at 09:45 if first 3 15m all above EMA5"""
    sc15 = get_5x15(sc, sd, 3)
    if len(sc15) < 3: return None, None
    if (sc15['close'] > sc15['ema5']).all():
        ep = sc15.iloc[-1].close
        return 585, ep
    return None, None

# ─── ENTRY: at 10:00 (after checking first 4 15m candles above EMA) ──
def entry_at_1000_c30_ema(sc, sd):
    """Enter at 10:00 if c30_bull AND first 4 15m above EMA10"""
    c30 = get_c30(sc)
    if c30 is None or c30.iloc[-1].close <= c30.iloc[0].open: return None, None
    sc15 = get_5x15(sc, sd, 4)
    if len(sc15) < 4 or not (sc15['close'] > sc15['ema10']).all(): return None, None
    t = sc[sc['jst_min']>=600]
    if len(t)==0: return None, None
    return 600, t.iloc[0].close

# ─── COMPUTE for all strategies ──────────────────────────────────────
# Strategy configs
strategies = [
    ('entry_0930_c30bull_time06_sl3pct', entry_at_0930, 'time_06', 'sl_3pct', None),
    ('entry_0930_c30wide_time06_sl3pct', entry_at_0930_wide, 'time_06', 'sl_3pct', None),
    ('entry_0930_c30bull_time06_sl2pct', entry_at_0930, 'time_06', 'sl_2pct', None),
    ('entry_0945_ema10_time06_sl3pct', entry_at_0945_ema3, 'time_06', 'sl_3pct', None),
    ('entry_0945_ema10_time03_sl3pct', entry_at_0945_ema3, 'time_03', 'sl_3pct', None),
    ('entry_0945_ema5_time06_sl3pct', entry_at_0945_ema5, 'time_06', 'sl_3pct', None),
    ('entry_1000_c30ema10_time06_sl3pct', entry_at_1000_c30_ema, 'time_06', 'sl_3pct', None),
    ('entry_0930_c30bull_time06_sl1pct', entry_at_0930, 'time_06', 'sl_1pct', None),
]

stop_map = {'sl_03pct':0.997,'sl_05pct':0.995,'sl_1pct':0.99,'sl_2pct':0.98,'sl_3pct':0.97}
exit_min_map = {'time_21':21*60,'time_00':24*60,'time_03':27*60,'time_06':30*60}

def should_enter(sc, sd, entry_func):
    """Returns (entry_min, entry_price) or (None, None)"""
    return entry_func(sc, sd)

def run_strategy(name, entry_func, exit_name, stop_name, extra_filter):
    trades = []
    for sd, sc in sessions.items():
        # Get entry
        entry_min, ep = entry_func(sc, sd)
        if entry_min is None:
            continue

        # Find entry in 1-min data
        t = sc[sc['jst_min']>=entry_min]
        if len(t) == 0:
            continue
        eidx = t.index[0]
        ep = t.iloc[0].open  # use open of the entry candle

        # Post-entry
        post = sc.iloc[eidx+1:]
        if len(post) < 2:
            continue

        highs = post['high'].values
        lows = post['low'].values
        closes = post['close'].values
        jst_arr = post['jst_min_fe'].values
        n = len(highs)
        cum_high = np.maximum.accumulate(highs)
        pre_low = sc.loc[:eidx, 'low'].min()

        # Stop
        st_val = stop_map.get(stop_name)
        sp = ep * st_val if st_val is not None else pre_low * 0.999

        stop_hit = np.where(lows <= sp)[0]
        si = stop_hit[0] if len(stop_hit) > 0 else n

        # Exit
        target_min = exit_min_map.get(exit_name, 30*60)
        exit_idx = n - 1
        exit_price = closes[-1]
        exit_reason = 'close'

        if si < exit_idx:
            exit_idx = si; exit_price = sp; exit_reason = 'stop'

        # Time exit
        hit = np.where(jst_arr >= float(target_min))[0]
        if len(hit) > 0 and hit[0] < exit_idx:
            exit_idx = hit[0]; exit_price = closes[hit[0]]; exit_reason = 'time'

        pnl = (exit_price - ep) / ep * 100

        entry_time = sc.loc[eidx, 'jst']
        exit_time = post.iloc[exit_idx]['jst']

        trades.append({
            'sd': sd, 'entry_time': entry_time, 'exit_time': exit_time,
            'entry_price': round(ep, 2), 'exit_price': round(exit_price, 2),
            'pnl': round(pnl, 2), 'exit_reason': exit_reason,
        })
    return trades

print('\nRunning strategies...', flush=True)
results = {}
for name, entry_func, exit_name, stop_name, extra_filter in strategies:
    td = run_strategy(name, entry_func, exit_name, stop_name, extra_filter)
    results[name] = td
    arr = np.array([t['pnl'] for t in td])
    print(f'  {name:<45s}: T={len(td):>3d}  WR={(arr>0).mean()*100:>5.1f}%  '
          f'avg={arr.mean():>+6.3f}%  tot={arr.sum():>+7.1f}R', flush=True)

# Year-by-year for top 3
print('\n=== YEAR-BY-YEAR ===')
for name in sorted(results, key=lambda n: np.array([t['pnl'] for t in results[n]]).sum(), reverse=True)[:3]:
    td = results[name]
    df_td = pd.DataFrame(td)
    df_td['year'] = pd.Series(pd.to_datetime([str(s) for s in df_td['sd']])).dt.year.values
    arr = df_td['pnl'].values
    print(f'\n{name}:')
    all_pos = True
    for yr, grp in df_td.groupby('year'):
        tot = grp['pnl'].sum()
        if tot <= 0: all_pos = False
        print(f'  {yr}: T={len(grp):>3d}  WR={(grp["pnl"]>0).mean()*100:>5.1f}%  '
              f'avg={grp["pnl"].mean():>+6.3f}%  tot={tot:>+7.1f}R')
    print(f'  TOTAL: {len(td)} trades, {(arr>0).mean()*100:.1f}% WR, {arr.mean():+.3f}R avg, {arr.sum():+.1f}R total')
    print(f'  All years positive: {all_pos}')

# ─── Excel Export for the best strategy ──────────────────────────────
print('\n\nBuilding Excel...', flush=True)

# Pick the best strategy
best_name = max(results, key=lambda n: np.array([t['pnl'] for t in results[n]]).sum())
best_trades = results[best_name]
print(f'Best: {best_name} ({len(best_trades)} trades)', flush=True)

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

wb = Workbook()
header_font = Font(bold=True, color='FFFFFF', size=11)
header_fill = PatternFill(start_color='2F5496', end_color='2F5496', fill_type='solid')
green_fill = PatternFill(start_color='C6EFCE', end_color='C6EFCE', fill_type='solid')
red_fill = PatternFill(start_color='FFC7CE', end_color='FFC7CE', fill_type='solid')
thin_border = Border(
    left=Side('thin'), right=Side('thin'),
    top=Side('thin'), bottom=Side('thin'))

# --- Overview Sheet ---
ws = wb.create_sheet('Overview')
rows = [
    ['JP225 BULLISH STRATEGY RESULTS', ''],
    ['Period', 'Jan 2020 - Jul 2026'],
    ['Data', 'JP225 1-min DUKASCOPY'],
    ['', ''],
    ['STRATEGY RULES', ''],
    ['Direction', 'LONG'],
    ['Entry', 'At 09:30 JST close if first 30-min candle (09:00-09:30) is bullish'],
    ['Entry Refinement', 'Buy at next 1-min tick after 09:30 on confirmation'],
    ['Stop Loss', f'3% below entry'],
    ['Exit', '06:00 JST next day (Tokyo session close)'],
    ['Filter', 'c30_bull: first 30-min candle closes above its open'],
    ['', ''],
    ['PERFORMANCE SUMMARY', ''],
    ['Metric', 'Value'],
]
df_best = pd.DataFrame(best_trades)
arr_best = df_best['pnl'].values
rows += [
    ['Total Trades', len(best_trades)],
    ['Win Rate', f'{(arr_best>0).mean()*100:.1f}%'],
    ['Avg PnL per Trade', f'{arr_best.mean():+.3f}R'],
    ['Total PnL', f'{arr_best.sum():+.1f}R'],
    ['Max Consecutive Wins', str(max(np.diff(np.where(np.concatenate([[False], arr_best<=0, [False]]))[0]))-1)],
    ['Max Consecutive Losses', str(max(np.diff(np.where(np.concatenate([[False], arr_best>0, [False]]))[0]))-1)],
]
# Compute max drawdown
cum = np.cumsum(arr_best)
peak = np.maximum.accumulate(cum)
dd = cum - peak
rows += [['Max Drawdown', f'{dd.min():+.1f}R']]
rows += [['', '']]
rows += [['YEAR-BY-YEAR', '']]
rows += [['Year', 'Trades', 'Win Rate', 'Avg PnL', 'Total PnL']]
df_best['year'] = pd.Series(pd.to_datetime([str(s) for s in df_best['sd']])).dt.year.values
for yr, grp in df_best.groupby('year'):
    rows += [[yr, len(grp), f'{(grp["pnl"]>0).mean()*100:.1f}%', f'{grp["pnl"].mean():+.3f}R', f'{grp["pnl"].sum():+.1f}R']]

for r, row in enumerate(rows, 1):
    for c, val in enumerate(row, 1):
        cell = ws.cell(row=r, column=c, value=val)
        cell.font = Font(size=11)
        if val in ['STRATEGY RULES','PERFORMANCE SUMMARY','YEAR-BY-YEAR','JP225 BULLISH STRATEGY RESULTS']:
            cell.font = Font(bold=True, size=13, color='2F5496')
        if r == 1:
            cell.font = Font(bold=True, size=14, color='2F5496')
ws.column_dimensions['A'].width = 40
ws.column_dimensions['B'].width = 60

# --- Trades Sheet ---
ws2 = wb.create_sheet('Long Trades')
cols = ['session_date','entry_time','exit_time','entry_price','exit_price','pnl','exit_reason']
headers = ['Session Date','Entry (JST)','Exit (JST)','Entry Price','Exit Price','PnL (R)','Exit Reason']
for c, h in enumerate(headers, 1):
    cell = ws2.cell(row=1, column=c, value=h)
    cell.font = header_font; cell.fill = header_fill
    cell.alignment = Alignment(horizontal='center', vertical='center')
    cell.border = thin_border

for i, (_, t) in enumerate(df_best.iterrows(), 2):
    row_data = [
        str(t['sd']),
        t['entry_time'].strftime('%Y-%m-%d %H:%M') if hasattr(t['entry_time'],'strftime') else str(t['entry_time']),
        t['exit_time'].strftime('%Y-%m-%d %H:%M') if hasattr(t['exit_time'],'strftime') else str(t['exit_time']),
        t['entry_price'], t['exit_price'], t['pnl'], t['exit_reason']
    ]
    for c, val in enumerate(row_data, 1):
        cell = ws2.cell(row=i, column=c, value=val)
        cell.border = thin_border
        cell.alignment = Alignment(horizontal='center')
        if c == 6:
            if val > 0: cell.fill = green_fill
            elif val < 0: cell.fill = red_fill

for c in range(1, len(headers)+1):
    ws2.column_dimensions[get_column_letter(c)].width = 20

# PnL Chart
chart = LineChart()
chart.title = 'Cumulative PnL (R)'
chart.style = 10
chart.y_axis.title = 'Cumulative PnL (R)'
chart.x_axis.title = 'Trade Number'
chart.width = 30
chart.height = 15
ws2.cell(row=1, column=len(headers)+2, value='Cumulative PnL')
for i, v in enumerate(np.cumsum(arr_best)):
    ws2.cell(row=i+2, column=len(headers)+2, value=round(float(v), 2))
data_ref = Reference(ws2, min_col=len(headers)+2, min_row=1, max_row=len(arr_best)+1)
chart.add_data(data_ref, titles_from_data=True)
chart.series[0].graphicalProperties.line.width = 25000
ws2.add_chart(chart, f'{get_column_letter(len(headers)+4)}2')

# --- Top Strategies Sheet ---
ws3 = wb.create_sheet('All Strategies')
ws3.cell(row=1, column=1, value='All Bullish Strategies Tested')
ws3.cell(row=1, column=1).font = Font(bold=True, size=13, color='2F5496')
headers3 = ['Strategy','Trades','Win Rate','Avg PnL','Total PnL','All Years Positive']
for c, h in enumerate(headers3, 1):
    cell = ws3.cell(row=2, column=c, value=h)
    cell.font = header_font; cell.fill = header_fill
    cell.border = thin_border
for r, (name, td) in enumerate(sorted(results.items(), key=lambda x: np.array([t['pnl'] for t in x[1]]).sum(), reverse=True), 3):
    arr = np.array([t['pnl'] for t in td])
    df_t = pd.DataFrame(td)
    df_t['year'] = pd.Series(pd.to_datetime([str(s) for s in df_t['sd']])).dt.year.values
    all_pos = all(df_t.groupby('year')['pnl'].sum() > 0)
    for c, val in enumerate([name, len(td), f'{(arr>0).mean()*100:.1f}%', f'{arr.mean():+.3f}R', f'{arr.sum():+.1f}R', 'YES' if all_pos else 'NO'], 1):
        cell = ws3.cell(row=r, column=c, value=val)
        cell.border = thin_border

ws3.column_dimensions['A'].width = 50
for cc in ['B','C','D','E','F']:
    ws3.column_dimensions[cc].width = 18

if 'Sheet' in wb.sheetnames:
    del wb['Sheet']

out_path = OUT / 'Bullish_Strategy_Final.xlsx'
wb.save(str(out_path))
print(f'\nSaved: {out_path}')
print(f'Done. {time.time()-t0:.1f}s', flush=True)
