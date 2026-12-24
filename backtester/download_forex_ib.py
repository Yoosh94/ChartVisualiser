"""
Interactive Brokers Forex Data Downloader (async version for Python 3.14)

Downloads 1-minute OHLC data for major forex pairs via IB API.
Requires TWS or IB Gateway running with API enabled.

Usage:
  python download_forex_ib.py

Config:
  - HOST: 127.0.0.1
  - PORT: 7497 (TWS paper) — change to 7496 for live, 4001 for Gateway live, 4002 for Gateway paper
"""

import asyncio, sys, os, json, time
from pathlib import Path
from datetime import datetime, timedelta, timezone

# Python 3.14 workaround: set up event loop BEFORE importing ib_insync
# (eventkit tries to get the event loop at module import time)
try:
    asyncio.get_event_loop()
except RuntimeError:
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)

import pandas as pd

try:
    from ib_insync import IB, Contract, util
except ImportError:
    print("ib_insync not installed. Run: pip install ib_insync")
    sys.exit(1)

HOST = '127.0.0.1'
PORT = 7497
CLIENT_ID = 42
DATA_DIR = Path(__file__).resolve().parent / 'public' / 'data'
MANIFEST = DATA_DIR / 'manifest.json'
START_YEAR = 2020
END_YEAR = datetime.now().year

FOREX_PAIRS = [
    ('EUR', 'USD', 'EURUSD'),
    ('GBP', 'USD', 'GBPUSD'),
    ('USD', 'JPY', 'USDJPY'),
    ('USD', 'CHF', 'USDCHF'),
    ('AUD', 'USD', 'AUDUSD'),
    ('USD', 'CAD', 'USDCAD'),
    ('NZD', 'USD', 'NZDUSD'),
]

def make_contract(symbol, currency):
    c = Contract()
    c.symbol = symbol
    c.currency = currency
    c.exchange = 'IDEALPRO'
    c.secType = 'CASH'
    return c

def bars_to_df(bars):
    if not bars:
        return None
    records = []
    for b in bars:
        records.append({
            'Date': b.date,
            'Open': b.open,
            'High': b.high,
            'Low': b.low,
            'Close': b.close,
            'Volume': b.volume if b.volume else 0,
        })
    df = pd.DataFrame(records)
    df['Date'] = pd.to_datetime(df['Date'], utc=True)
    return df

def save_yearly_csv(df, pair_name, year):
    pair_dir = DATA_DIR / f'{pair_name}_IB'
    pair_dir.mkdir(parents=True, exist_ok=True)
    path = pair_dir / f'{year}.csv'
    ydf = df[df['Date'].dt.year == year].copy()
    if ydf.empty:
        return False
    ydf['Date'] = ydf['Date'].dt.strftime('%Y-%m-%d %H:%M:%S%z')
    ydf['Date'] = ydf['Date'].str.replace(r'([+-]\d{2})(\d{2})$', r'\1:\2', regex=True)
    for col in ['Open', 'High', 'Low', 'Close']:
        ydf[col] = ydf[col].round(5)
    ydf.to_csv(path, index=False, columns=['Date', 'Open', 'High', 'Low', 'Close', 'Volume'])
    print(f'  -> Saved {len(ydf)} rows to {path.name}')
    return True

def update_manifest(pair_name):
    manifest_path = MANIFEST
    if manifest_path.exists():
        with open(manifest_path) as f:
            manifest = json.load(f)
    else:
        manifest = {'tickers': []}
    years = list(range(START_YEAR, END_YEAR + 1))
    entry = {
        'symbol': f'{pair_name}_IB',
        'name': f'{pair_name} (Interactive Brokers)',
        'years': years,
        'dataPath': f'/data/{pair_name}_IB',
        'type': 'forex',
    }
    for i, t in enumerate(manifest['tickers']):
        if t['symbol'] == entry['symbol']:
            manifest['tickers'][i] = entry
            break
    else:
        manifest['tickers'].append(entry)
    with open(manifest_path, 'w') as f:
        json.dump(manifest, f, indent=2)
    print(f'  -> Updated manifest for {pair_name}_IB')

async def download_pair(ib, symbol, currency, pair_name):
    print(f'\nDownloading {pair_name} ({symbol}/{currency})...')
    contract = make_contract(symbol, currency)
    await ib.qualifyContractsAsync(contract)
    print(f'  Contract: {contract.localSymbol}')

    all_bars = []
    current_end = datetime.now(timezone.utc)

    # IB limits 1-min data to ~6 months per request — use 90-day chunks
    while current_end > datetime(START_YEAR, 1, 1, tzinfo=timezone.utc):
        chunk_start = current_end - timedelta(days=90)
        if chunk_start < datetime(START_YEAR, 1, 1, tzinfo=timezone.utc):
            chunk_start = datetime(START_YEAR, 1, 1, tzinfo=timezone.utc)

        print(f'  {chunk_start.date()} to {current_end.date()}...', end=' ', flush=True)

        try:
            bars = await ib.reqHistoricalDataAsync(
                contract,
                endDateTime=current_end.strftime('%Y%m%d %H:%M:%S UTC'),
                durationStr='90 D',
                barSizeSetting='1 min',
                whatToShow='TRADES',
                useRTH=False,
                formatDate=1,
                timeout=120,
            )
            if bars:
                print(f'{len(bars)} bars')
                all_bars.extend(bars)
            else:
                print('0 bars')
        except Exception as e:
            print(f'ERROR: {e}')
            time.sleep(2)
            try:
                bars = await ib.reqHistoricalDataAsync(
                    contract,
                    endDateTime=current_end.strftime('%Y%m%d %H:%M:%S UTC'),
                    durationStr='90 D',
                    barSizeSetting='1 min',
                    whatToShow='TRADES',
                    useRTH=False,
                    formatDate=1,
                    timeout=120,
                )
                if bars:
                    print(f'  Retry OK: {len(bars)} bars')
                    all_bars.extend(bars)
                else:
                    print('  Retry: 0 bars')
            except Exception as e2:
                print(f'  Retry ERROR: {e2}')

        current_end = chunk_start
        await asyncio.sleep(0.3)

    if not all_bars:
        print(f'  WARNING: No data for {pair_name}')
        return

    df = bars_to_df(all_bars)
    df = df.drop_duplicates(subset='Date').sort_values('Date').reset_index(drop=True)
    print(f'\n  {pair_name}: {len(df)} rows total')
    print(f'  Range: {df["Date"].min()} to {df["Date"].max()}')

    for year in range(START_YEAR, END_YEAR + 1):
        save_yearly_csv(df, pair_name, year)

    update_manifest(pair_name)

async def connect_ib(ib):
    task = asyncio.create_task(
        ib.connectAsync(HOST, PORT, clientId=CLIENT_ID)
    )
    return await asyncio.wait_for(task, timeout=15)

async def main():
    ib = IB()
    print(f'Connecting to TWS at {HOST}:{PORT}...')
    try:
        await connect_ib(ib)
    except Exception as e:
        print(f'Connection failed: {type(e).__name__}: {e}')
        print()
        print('Make sure TWS or IB Gateway is running with API enabled.')
        print(f'  TWS paper: port 7497')
        return False

    print(f'Connected. Server time: {await ib.reqCurrentTimeAsync()}')
    print(f'Read-only mode: API is in read-only — suitable for data download')

    for symbol, currency, pair_name in FOREX_PAIRS:
        await download_pair(ib, symbol, currency, pair_name)
        await asyncio.sleep(0.5)

    ib.disconnect()
    print('\nDone! All forex pairs downloaded.')
    return True

if __name__ == '__main__':
    print('Interactive Brokers Forex Data Downloader')
    print(f'Period: {START_YEAR}-{END_YEAR}')
    print(f'Pairs: {", ".join(p[2] for p in FOREX_PAIRS)}')
    print(f'Output: {DATA_DIR}')
    print()
    success = asyncio.run(main())
    if not success:
        print('\nIB download failed.')
