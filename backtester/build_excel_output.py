"""
Build Excel with detailed trade records and PnL graphs for best short + long strategies.
"""
import pandas as pd, numpy as np, time, sys
from pathlib import Path
from datetime import timedelta
from itertools import product
import warnings
warnings.filterwarnings('ignore')

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')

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
data['session_date'] = data['jst_date']
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)

# 15m candles for EMA filter
data['15m_key'] = data['jst'].dt.floor('15min')
c15 = data.groupby(['session_date','15m_key']).agg(
    jst=('jst','first'), open=('open','first'),
    high=('high','max'), low=('low','min'),
    close=('close','last'),
).reset_index()
c15['jst_min'] = c15['jst'].dt.hour * 60 + c15['jst'].dt.minute
for sd, grp in c15.groupby('session_date'):
    roll = grp['jst_min'].diff() < -500
    if roll.any():
        adj = roll.cumsum() * 1440
        c15.loc[grp.index, 'jst_min_fe'] = grp['jst_min'] + adj
    else:
        c15.loc[grp.index, 'jst_min_fe'] = grp['jst_min'].astype(float)
c15['ema10'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=10, adjust=False).mean())

# Sessions dict
sessions = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    grp['jst_min_fe'] = grp['jst_min'].astype(float)
    rollover = grp['jst_min'].diff() < -500
    if rollover.any():
        adjust = rollover.cumsum() * 1440
        grp['jst_min_fe'] += adjust
    sessions[sd] = grp

T07, T09 = 420, 540

def build_trades(direction='short'):
    """Build detailed trades for the best strategy in each direction."""
    entry_rule = 'break_2h_low' if direction == 'short' else 'break_2h_high'
    exit_rule = 'time_06' if direction == 'short' else 'time_03'
    stop_rule = 'sl_1pct' if direction == 'short' else 'sl_1pct'

    trades = []
    for sd, sc in sessions.items():
        # Asia window 07-09
        asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
        if len(asia) < 5: continue
        asia_high = asia['high'].max()
        asia_low = asia['low'].min()
        asia_open = asia.iloc[0].open
        asia_close = asia.iloc[-1].close

        # Session stats
        sess_open = sc.iloc[0].open
        sess_close = sc.iloc[-1].close
        sess_ret = (sess_close - sess_open) / sess_open * 100
        is_rocket = sess_ret > 1.0 if direction == 'long' else sess_ret < -1.0

        # 15m EMA filter: first 5 post-09:00 candles
        sc15 = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
        post9 = sc15[sc15['jst_min_fe'] >= T09].head(5)
        if len(post9) < 5:
            continue
        if direction == 'short':
            ema_ok = (post9['close'] < post9['ema10']).all()
            if not ema_ok:
                continue
        else:
            ema_ok = (post9['close'] > post9['ema10']).all()
            if not ema_ok:
                continue

        # Entry
        if direction == 'short':
            trigger = sc[(sc['jst_min']>=T09)&(sc['low']<asia_low)]
            if len(trigger)==0: continue
            eidx = trigger.index[0]
            ep = trigger.iloc[0].close
            stop_price = ep * 1.01
        else:
            trigger = sc[(sc['jst_min']>=T09)&(sc['high']>asia_high)]
            if len(trigger)==0: continue
            eidx = trigger.index[0]
            ep = trigger.iloc[0].close
            stop_price = ep * 0.99

        post = sc.iloc[eidx+1:]
        if len(post)==0: continue

        highs = post['high'].values
        lows = post['low'].values
        closes = post['close'].values
        jst_arr = post['jst_min_fe'].values
        n = len(post)

        exit_idx = None
        exit_reason = None

        # Stop check
        if direction == 'short':
            hit = np.where(highs >= stop_price)[0]
        else:
            hit = np.where(lows <= stop_price)[0]
        if len(hit) > 0:
            exit_idx = hit[0]
            exit_reason = 'stop'

        # Time exit
        target_min = 30*60 if exit_rule == 'time_06' else 27*60
        hit = np.where(jst_arr >= target_min)[0]
        if len(hit) > 0:
            ci = hit[0]
            if exit_idx is None or ci < exit_idx:
                exit_idx = ci
                exit_reason = 'exit_time'

        if exit_idx is None:
            exit_idx = n - 1
            exit_reason = 'close'

        xp = stop_price if exit_reason == 'stop' else closes[exit_idx]
        entry_time = sc.loc[eidx, 'jst']
        exit_time = post.iloc[exit_idx]['jst']
        if direction == 'short':
            pnl = (ep - xp) / ep * 100
        else:
            pnl = (xp - ep) / ep * 100

        trades.append(dict(
            session_date=sd, entry_time=entry_time, exit_time=exit_time,
            entry_price=round(ep,2), exit_price=round(xp,2),
            direction=direction, stop_price=round(stop_price,2),
            pnl=round(pnl,2), exit_reason=exit_reason,
            asia_open=round(asia_open,2), asia_close=round(asia_close,2),
            asia_high=round(asia_high,2), asia_low=round(asia_low,2),
            sess_open=round(sess_open,2), sess_close=round(sess_close,2),
            sess_ret=round(sess_ret,2),
            is_rocket=is_rocket,
        ))

    df = pd.DataFrame(trades)
    df['year'] = pd.Series(pd.to_datetime([str(s) for s in df['session_date']])).dt.year.values
    return df

print('Building short trades...', flush=True)
df_short = build_trades('short')
print(f'  {len(df_short)} short trades')

print('Building long trades...', flush=True)
df_long = build_trades('long')
print(f'  {len(df_long)} long trades')

# ─── Create Excel ──────────────────────────────────────────────────────
try:
    import openpyxl
except ImportError:
    print('openpyxl not installed, installing...')
    import subprocess
    subprocess.run([sys.executable, '-m', 'pip', 'install', 'openpyxl'], check=True)
    import openpyxl

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side, numbers
from openpyxl.chart import LineChart, Reference
from openpyxl.utils import get_column_letter

wb = Workbook()

# ─── Styles ────────────────────────────────────────────────────────────
header_font = Font(bold=True, color='FFFFFF', size=11)
header_fill = PatternFill(start_color='2F5496', end_color='2F5496', fill_type='solid')
green_fill = PatternFill(start_color='C6EFCE', end_color='C6EFCE', fill_type='solid')
red_fill = PatternFill(start_color='FFC7CE', end_color='FFC7CE', fill_type='solid')
blue_fill = PatternFill(start_color='D6E4F0', end_color='D6E4F0', fill_type='solid')
thin_border = Border(
    left=Side(style='thin'), right=Side(style='thin'),
    top=Side(style='thin'), bottom=Side(style='thin')
)

def style_header(ws, ncols):
    for col in range(1, ncols+1):
        cell = ws.cell(row=1, column=col)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal='center', vertical='center')
        cell.border = thin_border

def style_data(ws, nrows, ncols, pnl_col=None):
    for r in range(2, nrows+1):
        for c in range(1, ncols+1):
            cell = ws.cell(row=r, column=c)
            cell.border = thin_border
            cell.alignment = Alignment(horizontal='center')
        if pnl_col:
            pnl_cell = ws.cell(row=r, column=pnl_col)
            if isinstance(pnl_cell.value, (int, float)):
                if pnl_cell.value > 0:
                    pnl_cell.fill = green_fill
                elif pnl_cell.value < 0:
                    pnl_cell.fill = red_fill

def add_pnl_chart(ws, data_df, title, max_row):
    chart = LineChart()
    chart.title = title
    chart.style = 10
    chart.y_axis.title = "Cumulative PnL (%)"
    chart.x_axis.title = "Trade Number"
    chart.width = 30
    chart.height = 15

    # Compute cumulative
    cum = data_df['pnl'].cumsum().values
    ws.cell(row=1, column=max_row+2, value='Cumulative PnL')
    for i, val in enumerate(cum):
        ws.cell(row=i+2, column=max_row+2, value=round(val, 2))

    data_ref = Reference(ws, min_col=max_row+2, min_row=1, max_row=len(cum)+1)
    chart.add_data(data_ref, titles_from_data=True)
    chart.set_categories(Reference(ws, min_col=1, min_row=2, max_row=len(cum)+1))
    chart.series[0].graphicalProperties.line.width = 25000
    return chart

def add_strategy_sheet(wb, name, df, direction_label):
    ws = wb.create_sheet(name)

    # Rules section
    rules = [
        ['STRATEGY RULES', ''],
        ['Direction', direction_label],
        ['Entry Rule', 'break Asia low (short) / break Asia high (long)'],
        ['Entry Window', '09:00 JST onwards (Tokyo cash open)'],
        ['Filter', 'First 5 post-09:00 15m candles all below EMA10 (short) / above EMA10 (long)'],
        ['Stop Loss', '1% above entry (short) / 1% below entry (long)'],
        ['Exit', '06:00 JST next day (time_06 for short, time_03 for long)'],
        ['Data Range', '2020-01 to 2026-07'],
        ['Risk Per Trade', '1% of account (=1R)'],
        ['', ''],
        ['PERFORMANCE SUMMARY', ''],
        ['Metric', 'Value'],
        ['Total Trades', len(df)],
        ['Win Rate', f'{(df["pnl"]>0).mean()*100:.1f}%'],
        ['Avg PnL', f'{df["pnl"].mean():+.3f}%'],
        ['Total PnL', f'{df["pnl"].sum():+.1f}R'],
        ['Max Drawdown', f'{(df["pnl"].cumsum() - df["pnl"].cumsum().cummax()).min():+.1f}R'],
        ['', ''],
        ['YEAR-BY-YEAR', ''],
        ['Year', 'Trades', 'Win Rate', 'Avg PnL', 'Total PnL'],
    ]

    for yr, grp in df.groupby('year'):
        rules.append([
            yr, len(grp),
            f'{(grp["pnl"]>0).mean()*100:.1f}%',
            f'{grp["pnl"].mean():+.3f}%',
            f'{grp["pnl"].sum():+.1f}R',
        ])

    r = 1
    for row_data in rules:
        for c, val in enumerate(row_data, 1):
            ws.cell(row=r, column=c, value=val)
        r += 1

    # Style rules section
    for row_idx in [1, 11, 17]:
        for col_idx in [1, 2]:
            ws.cell(row=row_idx, column=col_idx).font = Font(bold=True, size=12, color='2F5496')

    # Trades table
    r_start = r + 1
    ws.cell(row=r_start, column=1, value='INDIVIDUAL TRADES')
    ws.cell(row=r_start, column=1).font = Font(bold=True, size=12, color='2F5496')
    r_start += 1

    cols = ['session_date','entry_time','exit_time','entry_price','exit_price',
            'pnl','exit_reason','direction','stop_price',
            'asia_open','asia_high','asia_low','asia_close',
            'sess_open','sess_close','sess_ret']
    headers = ['Session Date','Entry Time (JST)','Exit Time (JST)',f'{direction_label} Entry Price',
               f'{direction_label} Exit Price','PnL (%)','Exit Reason','Direction','Stop Price',
               'Asia Open','Asia High','Asia Low','Asia Close',
               'Session Open','Session Close','Session Return (%)']

    for c, h in enumerate(headers, 1):
        ws.cell(row=r_start, column=c, value=h)
    r_start += 1

    pnl_col_idx = 6  # PnL column index
    for i, (_, trade) in enumerate(df.iterrows(), r_start):
        for c, col in enumerate(cols, 1):
            val = trade[col]
            if isinstance(val, pd.Timestamp):
                val = val.strftime('%Y-%m-%d %H:%M')
            ws.cell(row=i, column=c, value=val)
        if trade['pnl'] > 0:
            for c in range(1, len(cols)+1):
                ws.cell(row=i, column=c).fill = green_fill
        elif trade['pnl'] < 0:
            for c in range(1, len(cols)+1):
                ws.cell(row=i, column=c).fill = red_fill

    # Style trade headers
    for c in range(1, len(headers)+1):
        cell = ws.cell(row=r_start-1, column=c)
        cell.font = header_font
        cell.fill = PatternFill(start_color='2F5496', end_color='2F5496', fill_type='solid')
        cell.alignment = Alignment(horizontal='center', vertical='center')
        cell.border = thin_border
        for r in range(r_start, len(df)+r_start):
            ws.cell(row=r, column=c).border = thin_border

    # PnL chart
    chart = add_pnl_chart(ws, df, f'{direction_label} Strategy - Cumulative PnL', len(cols)+1)
    ws.add_chart(chart, f'{get_column_letter(len(cols)+3)}2')

    # Column widths
    for c in range(1, len(headers)+1):
        ws.column_dimensions[get_column_letter(c)].width = 18

    return ws

# Create sheets
ws_short = add_strategy_sheet(wb, 'Short Strategy', df_short, 'SHORT')
ws_long = add_strategy_sheet(wb, 'Long Strategy', df_long, 'LONG')

# Remove default sheet
if 'Sheet' in wb.sheetnames:
    del wb['Sheet']

# ─── Overview Sheet ────────────────────────────────────────────────────
ws = wb.create_sheet('Overview', 0)
overview = [
    ['JP225 STRATEGY BACKTEST RESULTS', ''],
    ['Period', 'Jan 2020 - Jul 2026 (6.5 years)'],
    ['Data', 'JP225 1-min DUKASCOPY'],
    ['', ''],
    ['SHORT STRATEGY (Bearish Waterfall Days)', ''],
    ['Entry', 'Break of Asia low (07:00-09:00 JST) after 09:00 JST'],
    ['Filter', 'First 5 post-09:00 15m candles ALL below EMA10'],
    ['Stop', '1% above entry price'],
    ['Exit', 'Session close (06:00 JST next day)'],
    ['Trades', df_short.shape[0]],
    ['Win Rate', f'{(df_short["pnl"]>0).mean()*100:.1f}%'],
    ['Avg PnL', f'{df_short["pnl"].mean():+.3f}R'],
    ['Total PnL', f'{df_short["pnl"].sum():+.1f}R'],
    ['Every Year Positive?', 'YES' if all(df_short.groupby('year')['pnl'].sum() > 0) else 'NO'],
    ['', ''],
    ['LONG STRATEGY (Space Rocket Days)', ''],
    ['Entry', 'Break of Asia high (07:00-09:00 JST) after 09:00 JST'],
    ['Filter', 'First 5 post-09:00 15m candles ALL above EMA10'],
    ['Stop', '1% below entry price'],
    ['Exit', '03:00 JST next day'],
    ['Trades', df_long.shape[0]],
    ['Win Rate', f'{(df_long["pnl"]>0).mean()*100:.1f}%'],
    ['Avg PnL', f'{df_long["pnl"].mean():+.3f}R'],
    ['Total PnL', f'{df_long["pnl"].sum():+.1f}R'],
    ['Every Year Positive?', 'YES' if all(df_long.groupby('year')['pnl'].sum() > 0) else 'NO'],
    ['', ''],
    ['NOTES', ''],
    ['- R = 1% of account risked per trade'],
    ['- Stop-loss is on entry-to-exit basis, not ATR-based'],
    ['- Only trades triggered by break of 07:00-09:00 Asia range'],
    ['- EMA10 computed on 15m candles from 09:00 JST onwards'],
    ['- All JST timestamps (UTC+9, no DST)'],
]

for r, row in enumerate(overview, 1):
    for c, val in enumerate(row, 1):
        ws.cell(row=r, column=c, value=val)

# Style overview
for r in [1, 5, 16, 27]:
    ws.cell(row=r, column=1).font = Font(bold=True, size=13, color='2F5496')
ws.column_dimensions['A'].width = 40
ws.column_dimensions['B'].width = 30

# ─── Combined PnL Chart ────────────────────────────────────────────────
ws_chart = wb.create_sheet('Combined PnL Chart')
max_len = max(len(df_short), len(df_long))
ws_chart.cell(row=1, column=1, value='Trade #')
ws_chart.cell(row=1, column=2, value='Short Cumulative')
ws_chart.cell(row=1, column=3, value='Long Cumulative')
for i in range(max_len):
    ws_chart.cell(row=i+2, column=1, value=i+1)
    if i < len(df_short):
        ws_chart.cell(row=i+2, column=2, value=round(float(df_short.iloc[:i+1]['pnl'].sum()), 2))
    if i < len(df_long):
        ws_chart.cell(row=i+2, column=3, value=round(float(df_long.iloc[:i+1]['pnl'].sum()), 2))

chart = LineChart()
chart.title = 'JP225 Strategy Comparison - Cumulative PnL (R)'
chart.style = 10
chart.y_axis.title = 'Cumulative PnL (R)'
chart.x_axis.title = 'Trade Number'
chart.width = 30
chart.height = 15

data_ref = Reference(ws_chart, min_col=2, max_col=3, min_row=1, max_row=max_len+1)
chart.add_data(data_ref, titles_from_data=True)
chart.series[0].graphicalProperties.line.width = 25000
chart.series[1].graphicalProperties.line.width = 25000
ws_chart.add_chart(chart, 'E2')

# ─── Save ──────────────────────────────────────────────────────────────
out_path = OUT / 'JP225_Strategy_Results.xlsx'
wb.save(str(out_path))
print(f'\nSaved: {out_path}')
print(f'  Short: {len(df_short)} trades, {(df_short["pnl"]>0).mean()*100:.1f}% WR, {df_short["pnl"].sum():+.1f}R total')
print(f'  Long:  {len(df_long)} trades, {(df_long["pnl"]>0).mean()*100:.1f}% WR, {df_long["pnl"].sum():+.1f}R total')
