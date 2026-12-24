"""
Gold (XAU/USD) Dukascopy Downloader

Downloads 1-minute OHLCV history for XAU/USD from Dukascopy, year by year,
into the same per-year CSV / dates.json / manifest.json convention used by
the other *_DUKA tickers (JP225_DUKA, SPX500_DUKA, NAS100_DUKA, DOW30_DUKA).

Usage:
  python download_gold_duka.py [--start-year YYYY] [--end-year YYYY]

Dukascopy's XAU/USD history starts 2003-05-05; default range here is
2020-present to match the other DUKA tickers already in this project.
"""
import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import dukascopy_python
from dukascopy_python.instruments import INSTRUMENT_FX_METALS_XAU_USD

DATA_DIR = Path(__file__).resolve().parent / 'public' / 'data'
OUT_DIR = DATA_DIR / 'GOLD_DUKA'
MANIFEST = DATA_DIR / 'manifest.json'
OFFSET_HOURS = 9  # matches every other Dukascopy ticker's dates.json in this project

parser = argparse.ArgumentParser()
parser.add_argument('--start-year', type=int, default=2020)
parser.add_argument('--end-year', type=int, default=datetime.now(timezone.utc).year)
args = parser.parse_args()

OUT_DIR.mkdir(parents=True, exist_ok=True)

all_dates = set()
years_written = []

for year in range(args.start_year, args.end_year + 1):
    # tz-aware UTC bounds: naive datetimes are localized to system time by
    # datetime.timestamp(), which shifted every year file by the local UTC
    # offset and duplicated the boundary minute between consecutive years.
    start = datetime(year, 1, 1, tzinfo=timezone.utc)
    end = datetime(year + 1, 1, 1, tzinfo=timezone.utc)
    print(f'Fetching {year}...', flush=True)

    df = dukascopy_python.fetch(
        INSTRUMENT_FX_METALS_XAU_USD,
        dukascopy_python.INTERVAL_MIN_1,
        dukascopy_python.OFFER_SIDE_BID,
        start,
        end,
    )

    if df.empty:
        print(f'  {year}: no data, skipping')
        continue

    out = df.reset_index()
    out['Date'] = out['timestamp'].dt.strftime('%Y-%m-%d %H:%M:%S') + '+00:00'
    out['Open'] = out['open'].round(3)
    out['High'] = out['high'].round(3)
    out['Low'] = out['low'].round(3)
    out['Close'] = out['close'].round(3)
    out['Volume'] = out['volume'].round(2)

    path = OUT_DIR / f'{year}.csv'
    out.to_csv(path, index=False, columns=['Date', 'Open', 'High', 'Low', 'Close', 'Volume'])
    print(f'  {year}: {len(out)} bars -> {path.name}')
    years_written.append(year)

    display_dates = (df.index + pd.Timedelta(hours=OFFSET_HOURS)).strftime('%Y-%m-%d')
    all_dates.update(display_dates)

dates_path = OUT_DIR / 'dates.json'
with open(dates_path, 'w') as f:
    json.dump({'offsetHours': OFFSET_HOURS, 'dates': sorted(all_dates)}, f)
print(f'Wrote {dates_path.name} ({len(all_dates)} trading days)')

if MANIFEST.exists():
    with open(MANIFEST) as f:
        manifest = json.load(f)
else:
    manifest = {'tickers': []}

entry = {
    'symbol': 'GOLD_DUKA',
    'name': 'Gold XAU/USD (Dukascopy)',
    'years': years_written,
    'dataPath': '/data/GOLD_DUKA',
    'type': 'commodity',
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
print(f'\nData saved to: {OUT_DIR}')
