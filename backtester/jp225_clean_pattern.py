import pandas as pd

df = pd.read_excel('C:/personalDev/ChartVisualiser/backtester/public/jp225_waterfall_analysis.xlsx', sheet_name='Waterfall Days')

def parse_t(t):
    if pd.isna(t): return None
    h,m = str(t).split(':')
    return int(h)*60 + int(m)

df['high_min'] = df['High Time'].apply(parse_t)
df['low_min'] = df['Low Time'].apply(parse_t)

# Clean pattern: high in 07:00-12:00 JST (420-720 min), low in 21:00-07:00 (1260-420 min wraps)
asia_high = df['high_min'].between(420, 720)
us_low = (df['low_min'] >= 1260) | (df['low_min'] <= 420)
clean = df[asia_high & us_low].copy()

print(f'Clean pattern (Asia high, US/overnight low): {len(clean)}/{len(df)} ({len(clean)/len(df)*100:.0f}%)')
print()
print(f'Mean hours high-to-low: {clean["Hours HtoL"].mean():.1f}h')
print(f'Median hours high-to-low: {clean["Hours HtoL"].median():.1f}h')
print(f'Mean drop high-to-low: {clean["Drop HtoL%"].mean():.1f}%')
print(f'Mean intraday close %: {clean["Intra%"].mean():.1f}%')
print(f'Mean range %: {clean["Range%"].mean():.1f}%')
print()
print('Most recent 20 (check these charts first):')
print(f'  {"Date":<12s} {"High":>6s} {"Low":>6s} {"HtoL%":>7s} {"Intra%":>7s} {"Hours":>6s}')
print('  ' + '-'*45)
for _, r in clean.head(20).iterrows():
    print(f'  {r["Date"]:<12s} {r["High Time"]:>6s} {r["Low Time"]:>6s} {r["Drop HtoL%"]:>6.1f}% {r["Intra%"]:>6.1f}% {r["Hours HtoL"]:>5.1f}')
