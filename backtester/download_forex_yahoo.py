"""
Yahoo Finance Forex Data Downloader

Downloads daily OHLC data for major forex pairs via yfinance.
No account needed — works immediately.
Saves in the same format as the existing project data.

Usage:
  python download_forex_yahoo.py
"""

import sys, os, json, time
from pathlib import Path
from datetime import datetime, timezone
import pandas as pd

try:
    import yfinance as yf
except ImportError:
    print("yfinance not installed. Run: pip install yfinance")
    sys.exit(1)

DATA_DIR = Path(__file__).resolve().parent / 'public' / 'data'
MANIFEST = DATA_DIR / 'manifest.json'
START_YEAR = 2020
END_YEAR = datetime.now().year

FOREX_PAIRS = {
    'EURUSD': 'EURUSD=X',
    'GBPUSD': 'GBPUSD=X',
    'USDJPY': 'USDJPY=X',
    'USDCHF': 'USDCHF=X',
    'AUDUSD': 'AUDUSD=X',
    'USDCAD': 'USDCAD=X',
    'NZDUSD': 'NZDUSD=X',
}

DATA_DIR.mkdir(parents=True, exist_ok=True)

for pair_name, yahoo_sym in FOREX_PAIRS.items():
    print(f'\nDownloading {pair_name} ({yahoo_sym})...')
    print(f'  Period: {START_YEAR}-{END_YEAR}')

    try:
        df = yf.download(yahoo_sym, start=f'{START_YEAR}-01-01', end=f'{END_YEAR}-12-31', progress=True)

        if df.empty:
            print(f'  WARNING: No data for {pair_name}')
            continue

        df = df.reset_index()
        if isinstance(df.columns, pd.MultiIndex):
            df.columns = df.columns.get_level_values(0)
        df.columns = [c.capitalize() for c in df.columns]
        if 'Datetime' in df.columns:
            df.rename(columns={'Datetime': 'Date'}, inplace=True)

        df['Date'] = pd.to_datetime(df['Date'], utc=True)
        df['Date'] = df['Date'].dt.strftime('%Y-%m-%d %H:%M:%S%z')
        df['Date'] = df['Date'].str.replace(r'([+-]\d{2})(\d{2})$', r'\1:\2', regex=True)

        for col in ['Open', 'High', 'Low', 'Close']:
            df[col] = df[col].round(5)

        pair_dir = DATA_DIR / f'{pair_name}_YAHOO'
        pair_dir.mkdir(parents=True, exist_ok=True)

        total = 0
        for year in range(START_YEAR, END_YEAR + 1):
            ydf = df[pd.to_datetime(df['Date']).dt.year == year]
            if ydf.empty:
                continue
            path = pair_dir / f'{year}.csv'
            ydf.to_csv(path, index=False, columns=['Date', 'Open', 'High', 'Low', 'Close', 'Volume'])
            total += len(ydf)
            print(f'  {year}: {len(ydf)} rows')

        print(f'  Total: {total} rows')

    except Exception as e:
        print(f'  ERROR: {e}')
        continue

    time.sleep(0.5)

# ─── Update manifest ─────────────────────────────────────────────────────
print(f'\nUpdating manifest...')

if MANIFEST.exists():
    with open(MANIFEST) as f:
        manifest = json.load(f)
else:
    manifest = {'tickers': []}

years_list = list(range(START_YEAR, END_YEAR + 1))

for pair_name in FOREX_PAIRS:
    entry = {
        'symbol': f'{pair_name}_YAHOO',
        'name': f'{pair_name} (Yahoo Finance)',
        'years': years_list,
        'dataPath': f'/data/{pair_name}_YAHOO',
        'type': 'forex',
    }
    for i, t in enumerate(manifest['tickers']):
        if t['symbol'] == entry['symbol']:
            manifest['tickers'][i] = entry
            break
    else:
        manifest['tickers'].append(entry)

with open(MANIFEST, 'w') as f:
    json.dump(manifest, f, indent=2)

print('Done! Manifest updated.')
print(f'\nData saved to: {DATA_DIR}')
print(f'Pairs: {", ".join(FOREX_PAIRS.keys())} (daily OHLC)')
