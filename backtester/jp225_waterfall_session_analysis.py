import pandas as pd, numpy as np
from pathlib import Path
from datetime import timedelta

DATA_DIR = Path(r"C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA")
OUT = DATA_DIR.parent.parent

def parse(p):
    df = pd.read_csv(p, parse_dates=['Date'])
    df.columns=['time','open','high','low','close','volume']
    df['time']=pd.to_datetime(df['time'],utc=True)
    return df

print('Loading...')
data = pd.concat([parse(DATA_DIR/f'{y}.csv') for y in range(2020,2027) if (DATA_DIR/f'{y}.csv').exists()],
                 ignore_index=True).sort_values('time').reset_index(drop=True)
data['jst_time'] = data['time'] + timedelta(hours=9)

# Define session day: 07:00 JST to 06:59 JST next day
data['jst_hour'] = data['jst_time'].dt.hour
data['jst_date_cal'] = data['jst_time'].dt.date
data['session_date'] = data['jst_date_cal']
mask_early = data['jst_hour'] < 7
data.loc[mask_early, 'session_date'] = data.loc[mask_early, 'jst_date_cal'] - timedelta(days=1)

# Per-session aggregation
session = data.groupby('session_date').agg(
    open=('open','first'), high=('high','max'), low=('low','min'),
    close=('close','last'), volume=('volume','sum')).reset_index()
session['prev_close'] = session['close'].shift(1)
session = session.dropna()
session['chg_pct'] = (session['close']-session['prev_close'])/session['prev_close']*100
session['intraday'] = (session['close']-session['open'])/session['open']*100
session['range_pct'] = (session['high']-session['low'])/session['low']*100
session['year'] = session['session_date'].apply(lambda d: d.year)
session['month'] = session['session_date'].apply(lambda d: d.month)

# Find HIGH and LOW times within each session
high_idx = data.groupby('session_date')['high'].idxmax()
high_times = data.loc[high_idx, ['session_date','jst_time']].set_index('session_date')['jst_time']
low_idx = data.groupby('session_date')['low'].idxmin()
low_times = data.loc[low_idx, ['session_date','jst_time']].set_index('session_date')['jst_time']
first_idx = data.groupby('session_date')['jst_time'].idxmin()
first_times = data.loc[first_idx, ['session_date','jst_time']].set_index('session_date')['jst_time']
last_idx = data.groupby('session_date')['jst_time'].idxmax()
last_times = data.loc[last_idx, ['session_date','jst_time']].set_index('session_date')['jst_time']

session['high_time'] = session['session_date'].map(high_times)
session['low_time'] = session['session_date'].map(low_times)
session['first_time'] = session['session_date'].map(first_times)
session['last_time'] = session['session_date'].map(last_times)

session['high_hour'] = session['high_time'].apply(lambda x: x.hour + x.minute/60 if pd.notna(x) else None)
session['low_hour'] = session['low_time'].apply(lambda x: x.hour + x.minute/60 if pd.notna(x) else None)
session['drop_high_to_low'] = (session['high']-session['low'])/session['low']*100
session['high_to_low_hours'] = ((session['low_time']-session['high_time']).dt.total_seconds()/3600).apply(lambda x: round(x,1) if pd.notna(x) else None)

# Categorize high/low formation periods
def period(h):
    if h is None: return 'N/A'
    if 7 <= h < 9: return '1_PreOpen'
    if 9 <= h < 12: return '2_Tokyo_AM'
    if 12 <= h < 15: return '3_Tokyo_PM'
    if 15 <= h < 18: return '4_London_Open'
    if 18 <= h < 21: return '5_Europe_Afternoon'
    if 21 <= h < 24: return '6_US_Open'
    if 0 <= h < 3: return '7_US_Afternoon'
    if 3 <= h < 7: return '8_Asia_Overnight'
    return 'N/A'

session['high_period'] = session['high_hour'].apply(period)
session['low_period'] = session['low_hour'].apply(period)

# Filter: large red days (session close < open by >1%)
red = session[(session['intraday']<-1.0)].copy()
red = red.sort_values('session_date', ascending=False)

# Build Excel writer
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

wb = Workbook()

# --- Sheet 1: All waterfall days ---
ws1 = wb.active
ws1.title = "Waterfall Days"

headers = ['Date', 'Open', 'High', 'Low', 'Close', 'Intra%', 'Chg%', 'Range%',
           'High Time', 'High Period', 'Low Time', 'Low Period',
           'Drop HtoL%', 'Hours HtoL', 'Session Start', 'Session End']
for col, h in enumerate(headers, 1):
    c = ws1.cell(row=1, column=col, value=h)
    c.font = Font(bold=True, color='FFFFFF')
    c.fill = PatternFill(start_color='333333', end_color='333333', fill_type='solid')
    c.alignment = Alignment(horizontal='center')
    c.border = Border(bottom=Side(style='thin'))

for i, (_, r) in enumerate(red.iterrows(), 2):
    ws1.cell(row=i, column=1, value=str(r['session_date']))
    ws1.cell(row=i, column=2, value=round(r['open'],1))
    ws1.cell(row=i, column=3, value=round(r['high'],1))
    ws1.cell(row=i, column=4, value=round(r['low'],1))
    ws1.cell(row=i, column=5, value=round(r['close'],1))
    ws1.cell(row=i, column=6, value=round(r['intraday'],2))
    ws1.cell(row=i, column=7, value=round(r['chg_pct'],2))
    ws1.cell(row=i, column=8, value=round(r['range_pct'],2))
    
    ht = r['high_time']; ws1.cell(row=i, column=9, value=f'{ht.hour:02d}:{ht.minute:02d}' if pd.notna(ht) else '')
    ws1.cell(row=i, column=10, value=r['high_period'])
    lt = r['low_time']; ws1.cell(row=i, column=11, value=f'{lt.hour:02d}:{lt.minute:02d}' if pd.notna(lt) else '')
    ws1.cell(row=i, column=12, value=r['low_period'])
    ws1.cell(row=i, column=13, value=round(r['drop_high_to_low'],1))
    ws1.cell(row=i, column=14, value=r['high_to_low_hours'])
    ft = r['first_time']; ws1.cell(row=i, column=15, value=f'{ft.hour:02d}:{ft.minute:02d}' if pd.notna(ft) else '')
    lt2 = r['last_time']; ws1.cell(row=i, column=16, value=f'{lt2.hour:02d}:{lt2.minute:02d}' if pd.notna(lt2) else '')
    
    # Color the drop severity
    if r['intraday'] < -3:
        for col in range(1, 17):
            ws1.cell(row=i, column=col).fill = PatternFill(start_color='FFCCCC', end_color='FFCCCC', fill_type='solid')
    elif r['intraday'] < -2:
        for col in range(1, 17):
            ws1.cell(row=i, column=col).fill = PatternFill(start_color='FFE0CC', end_color='FFE0CC', fill_type='solid')

for col in range(1, 17):
    ws1.column_dimensions[get_column_letter(col)].width = 14
ws1.column_dimensions['A'].width = 14
ws1.column_dimensions['I'].width = 14
ws1.column_dimensions['K'].width = 14
ws1.column_dimensions['O'].width = 14
ws1.column_dimensions['P'].width = 14
ws1.auto_filter.ref = f'A1:P{len(red)+1}'
ws1.freeze_panes = 'A2'

# --- Sheet 2: Summary stats ---
ws2 = wb.create_sheet("Summary")
ws2.cell(row=1, column=1, value="WATERFALL DAYS SUMMARY (session 07:00-06:59 JST)")
ws2.cell(row=1, column=1).font = Font(bold=True, size=14)

ws2.cell(row=3, column=1, value="HIGH FORMATION PERIODS:"); ws2.cell(row=3, column=1).font = Font(bold=True)
ws2.cell(row=4, column=1, value="Period"); ws2.cell(row=4, column=2, value="Count"); ws2.cell(row=4, column=3, value="%")
for idx, (pn, grp) in enumerate(red.groupby('high_period'), 5):
    ws2.cell(row=idx, column=1, value=pn)
    ws2.cell(row=idx, column=2, value=len(grp))
    ws2.cell(row=idx, column=3, value=f'{len(grp)/len(red)*100:.1f}%')

r = 5 + red['high_period'].nunique() + 1
ws2.cell(row=r, column=1, value="LOW FORMATION PERIODS:"); ws2.cell(row=r, column=1).font = Font(bold=True)
ws2.cell(row=r+1, column=1, value="Period"); ws2.cell(row=r+1, column=2, value="Count"); ws2.cell(row=r+1, column=3, value="%")
for idx, (pn, grp) in enumerate(red.groupby('low_period'), r+2):
    ws2.cell(row=idx, column=1, value=pn)
    ws2.cell(row=idx, column=2, value=len(grp))
    ws2.cell(row=idx, column=3, value=f'{len(grp)/len(red)*100:.1f}%')

r2 = r + 2 + red['low_period'].nunique() + 1
ws2.cell(row=r2, column=1, value="HIGH->LOW PATTERN CROSS-TAB (High × Low):"); ws2.cell(row=r2, column=1).font = Font(bold=True)
ct = pd.crosstab(red['high_period'], red['low_period'])
ws2.cell(row=r2+1, column=1, value="High \\ Low")
for j, lp in enumerate(ct.columns, 2):
    ws2.cell(row=r2+1, column=j, value=lp)
for i, hp in enumerate(ct.index, r2+2):
    ws2.cell(row=i, column=1, value=hp)
    for j, lp in enumerate(ct.columns, 2):
        ws2.cell(row=i, column=j, value=ct.loc[hp, lp])

r3 = r2 + 2 + len(ct.index) + 2
ws2.cell(row=r3, column=1, value=f"Total waterfall days: {len(red)}")
ws2.cell(row=r3+1, column=1, value=f"Mean intraday drop: {red['intraday'].mean():.1f}%")
ws2.cell(row=r3+2, column=1, value=f"Mean range: {red['range_pct'].mean():.1f}%")
ws2.cell(row=r3+3, column=1, value=f"Mean hours high-to-low: {red['high_to_low_hours'].mean():.1f}")
ws2.cell(row=r3+4, column=1, value=f"Per year: {len(red)/7:.0f} avg ({','.join([str(len(red[red['year']==y])) for y in range(2020,2027)])})")

# --- Sheet 3: By year-month ---
ws3 = wb.create_sheet("Monthly Breakdown")
ws3.cell(row=1, column=1, value="YEAR-MONTH BREAKDOWN")
ws3.cell(row=1, column=1).font = Font(bold=True, size=12)
ws3.cell(row=3, column=1, value="Year"); ws3.cell(row=3, column=2, value="Month")
ws3.cell(row=3, column=3, value="Count"); ws3.cell(row=3, column=4, value="Avg Intra%")
ws3.cell(row=3, column=5, value="Dates")
for c in ws3[3]:
    c.font = Font(bold=True)
row = 4
for y in range(2020,2027):
    for m in range(1,13):
        sub = red[(red['year']==y)&(red['month']==m)]
        if len(sub)==0: continue
        ws3.cell(row=row, column=1, value=y)
        ws3.cell(row=row, column=2, value=m)
        ws3.cell(row=row, column=3, value=len(sub))
        ws3.cell(row=row, column=4, value=f'{sub["intraday"].mean():.1f}%')
        dates = ', '.join([str(d) for d in sub['session_date']])
        ws3.cell(row=row, column=5, value=dates)
        row += 1

outpath = OUT / 'jp225_waterfall_analysis.xlsx'
wb.save(outpath)
print(f'Saved to {outpath}')
print(f'Total waterfall days: {len(red)}')
print(f'\nHIGH formation periods:')
for pn, grp in sorted(red.groupby('high_period')):
    print(f'  {pn}: {len(grp)} ({len(grp)/len(red)*100:.1f}%)')
print(f'\nLOW formation periods:')
for pn, grp in sorted(red.groupby('low_period')):
    print(f'  {pn}: {len(grp)} ({len(grp)/len(red)*100:.1f}%)')
print(f'\nHigh->Low cross-tab:')
ct = pd.crosstab(red['high_period'], red['low_period'])
print(ct)
