"""
Wire the already-downloaded TSLA (Interactive Brokers) 1-minute CSVs into the backtester's
ticker registry, matching the convention every other *_DUKA/*_IB ticker uses.

Source: ../data/IBTSLA_STK_1min_<year>_COMPLETE_*.csv (already true UTC, includes pre/post
market — downloaded with useRTH=False). Only the 1-minute years are wired up here; IB's 5-minute
TSLA files for 2021-2024 also exist in ../data/ but aren't integrated (the app's aggregation
pipeline expects a uniform 1-minute base per ticker, and mixing granularities within one ticker
is a bigger change than what was asked for).
"""
import glob
import json
from pathlib import Path

import pandas as pd

REPO_DATA_DIR = Path(__file__).resolve().parent.parent / 'data'
OUT_DIR = Path(__file__).resolve().parent / 'public' / 'data' / 'TSLA_IB'
MANIFEST = Path(__file__).resolve().parent / 'public' / 'data' / 'manifest.json'
OFFSET_HOURS = 9  # matches every other ticker's dates.json in this project (unused at runtime)

OUT_DIR.mkdir(parents=True, exist_ok=True)

source_files = sorted(glob.glob(str(REPO_DATA_DIR / 'IBTSLA_STK_1min_*_COMPLETE_*.csv')))
if not source_files:
    raise SystemExit(f'No IBTSLA_STK_1min_*_COMPLETE_*.csv files found under {REPO_DATA_DIR}')

all_dates = set()
years_written = []

for src in source_files:
    year = int(Path(src).name.split('_')[3])
    df = pd.read_csv(src)
    df['_ts'] = pd.to_datetime(df['Date'], utc=True)
    df = df.sort_values('_ts').drop_duplicates(subset='_ts')

    out_path = OUT_DIR / f'{year}.csv'
    df.to_csv(out_path, index=False, columns=['Date', 'Open', 'High', 'Low', 'Close', 'Volume'])
    print(f'{year}: {len(df)} bars -> {out_path.name}  ({df["_ts"].min()} to {df["_ts"].max()})')
    years_written.append(year)

    display_dates = (df['_ts'] + pd.Timedelta(hours=OFFSET_HOURS)).dt.strftime('%Y-%m-%d')
    all_dates.update(display_dates)

dates_path = OUT_DIR / 'dates.json'
with open(dates_path, 'w') as f:
    json.dump({'offsetHours': OFFSET_HOURS, 'dates': sorted(all_dates)}, f)
print(f'Wrote {dates_path.name} ({len(all_dates)} trading days)')

with open(MANIFEST) as f:
    manifest = json.load(f)

entry = {
    'symbol': 'TSLA_IB',
    'name': 'Tesla (Interactive Brokers)',
    'years': sorted(years_written),
    'dataPath': '/data/TSLA_IB',
    'type': 'equity',
}
for i, t in enumerate(manifest['tickers']):
    if t['symbol'] == entry['symbol']:
        manifest['tickers'][i] = entry
        break
else:
    manifest['tickers'].append(entry)

with open(MANIFEST, 'w') as f:
    json.dump(manifest, f, indent=2)

print('Manifest updated.')
