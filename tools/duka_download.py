"""
Dukascopy downloader / incremental updater for the backtester's price data.

Writes the per-year CSV + dates.json + manifest.json layout the app reads from
`backtester/public/data/<SYMBOL>/`, matching the convention download_gold_duka.py established.

Usage:
  python tools/duka_download.py --list                     # show the registry + what's on disk
  python tools/duka_download.py --update                   # resume EVERY instrument with data
  python tools/duka_download.py --update --indices         # resume just the indices
  python tools/duka_download.py --update --forex           # resume just the forex pairs
  python tools/duka_download.py --update --symbol JP225_DUKA,EURUSD_DUKA
  python tools/duka_download.py --indices --start 2020-01-01 --reverse   # full backfill
  python tools/duka_download.py --forex --start 2020-01-01               # forex backfill

`--update` never overwrites history: it resumes from each instrument's own last bar, re-fetches
that last (possibly partial) day, and merges on timestamp. Bars are merged a year at a time, and a
month that still fails after retries stops that instrument before its year is written, so a re-run
of `--update` carries on from the last complete year instead of leaving a gap.
"""
import argparse
import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
import dukascopy_python
from dukascopy_python import instruments as duka_instruments
from dukascopy_python.instruments import (
    INSTRUMENT_IDX_ASIA_E_N225JAP,
    INSTRUMENT_IDX_AMERICA_E_SANDP_500,
    INSTRUMENT_IDX_AMERICA_E_NQ_100,
    INSTRUMENT_IDX_AMERICA_E_D_J_IND,
    INSTRUMENT_FX_METALS_XAU_USD,
)

REPO = Path(__file__).resolve().parent.parent
DATA_DIR = REPO / 'backtester' / 'public' / 'data'
MANIFEST = DATA_DIR / 'manifest.json'

# Display-timezone offset baked into every dates.json in this project (JST wall-clock).
OFFSET_HOURS = 9

COLUMNS = ['Date', 'Open', 'High', 'Low', 'Close', 'Volume']

# A month that still fails after the library's own quick retries is tried again after these pauses.
RETRY_WAITS = (10, 30)

# Windows refuses to replace a file another process has open for a moment — the dev server reading
# it for a browser, or a virus scanner checking the new copy — so a replace is retried this often.
REPLACE_ATTEMPTS = 10

# Set on Ctrl+C so workers stop at the next month instead of the pool waiting them out.
STOP = threading.Event()


class Stopped(Exception):
    pass


# symbol -> how to fetch it and how it is described in manifest.json
REGISTRY = {
    'JP225_DUKA': {
        'instrument': INSTRUMENT_IDX_ASIA_E_N225JAP,
        'name': 'Japan 225 (Dukascopy)', 'type': 'index', 'index': True,
    },
    'SPX500_DUKA': {
        'instrument': INSTRUMENT_IDX_AMERICA_E_SANDP_500,
        'name': 'S&P 500 (Dukascopy)', 'type': 'index', 'index': True,
    },
    'NAS100_DUKA': {
        'instrument': INSTRUMENT_IDX_AMERICA_E_NQ_100,
        'name': 'Nasdaq 100 (Dukascopy)', 'type': 'index', 'index': True,
    },
    'DOW30_DUKA': {
        'instrument': INSTRUMENT_IDX_AMERICA_E_D_J_IND,
        'name': 'Dow 30 (Dukascopy)', 'type': 'index', 'index': True,
    },
    'GOLD_DUKA': {
        'instrument': INSTRUMENT_FX_METALS_XAU_USD,
        'name': 'Gold XAU/USD (Dukascopy)', 'type': 'commodity', 'index': False,
        'vol_decimals': 2,
    },
}

# Every currency pair the library lists — majors, then crosses and exotics — stored as e.g.
# EURUSD_DUKA: pips.ts keeps the part before the first underscore and needs the six-letter pair.
# Prices round to 6 dp, which is lossless for every pair (they quote 3-5 dp) and strips float noise.
# Listed but no longer quoted (checked 2026-11-27): RUB pairs stop in 2022, BRL/NZD have no data.
FX_DELISTED = {'EUR/RUB', 'USD/RUB', 'USD/BRL', 'USD/NZD'}
for _group in ('INSTRUMENT_FX_MAJORS_', 'INSTRUMENT_FX_CROSSES_'):
    for _pair in sorted(getattr(duka_instruments, c) for c in dir(duka_instruments) if c.startswith(_group)):
        if _pair not in FX_DELISTED:
            REGISTRY[_pair.replace('/', '') + '_DUKA'] = {
                'instrument': _pair, 'name': f'{_pair} (Dukascopy)', 'type': 'forex', 'index': False,
                'price_decimals': 6, 'vol_decimals': 4,
            }


# ---------------------------------------------------------------------------
# Disk helpers
# ---------------------------------------------------------------------------

def year_files(symbol):
    d = DATA_DIR / symbol
    if not d.is_dir():
        return []
    return sorted(p for p in d.glob('*.csv') if p.stem.isdigit())


def last_bar(symbol):
    """Timestamp of the newest bar on disk, or None when the instrument has no data yet."""
    files = year_files(symbol)
    if not files:
        return None
    df = pd.read_csv(files[-1])
    if df.empty:
        return None
    return pd.to_datetime(df['Date'].iloc[-1], utc=True, format='mixed')


# ---------------------------------------------------------------------------
# Fetching
# ---------------------------------------------------------------------------

def fetch_month(instrument, start, end, label):
    """One library fetch. The library retries a few times a second apart; anything longer than a
    blip gets these slower retries before the error is raised."""
    for pause in (*RETRY_WAITS, None):
        try:
            return dukascopy_python.fetch(
                instrument, dukascopy_python.INTERVAL_MIN_1,
                dukascopy_python.OFFER_SIDE_BID, start, end,
            )
        except Exception as e:                                  # noqa: BLE001 - retried, then raised
            if pause is None:
                raise
            print(f'    {label} {start:%Y-%m-%d} .. {end:%Y-%m-%d}: {type(e).__name__}: {e} '
                  f'- retrying in {pause}s', flush=True)
            if STOP.wait(pause):
                raise Stopped from e


def fetch_range(instrument, start, end, label):
    """Fetch [start, end) a month at a time, so a long pull reports progress and stays under
    the library's per-request bar limit. A month that still fails raises: skipping it would leave a
    gap that --update, which resumes from the last bar, never revisits."""
    chunks = []
    cursor = start
    while cursor < end:
        if STOP.is_set():
            raise Stopped
        stop = min(cursor + timedelta(days=31), end)
        df = fetch_month(instrument, cursor, stop, label)
        if not df.empty:
            chunks.append(df)
        print(f'    {label} {cursor:%Y-%m-%d} .. {stop:%Y-%m-%d}: {len(df)} bars', flush=True)
        cursor = stop
    if not chunks:
        return pd.DataFrame()
    return pd.concat(chunks)


def to_rows(df, price_decimals, vol_decimals):
    """Dukascopy frame -> the CSV shape the app parses."""
    out = pd.DataFrame(index=df.index)
    out['Date'] = df.index.strftime('%Y-%m-%d %H:%M:%S') + '+00:00'
    out['Open'] = df['open'].round(price_decimals)
    out['High'] = df['high'].round(price_decimals)
    out['Low'] = df['low'].round(price_decimals)
    out['Close'] = df['close'].round(price_decimals)
    out['Volume'] = df['volume'].round(vol_decimals)
    out['_ts'] = df.index
    return out.reset_index(drop=True)


# ---------------------------------------------------------------------------
# Merge + write
# ---------------------------------------------------------------------------

def year_chunks(start, end):
    """Split [start, end) at year boundaries — one chunk per year file."""
    while start < end:
        stop = min(datetime(start.year + 1, 1, 1, tzinfo=timezone.utc), end)
        yield start, stop
        start = stop


def merge_year(symbol, year, fresh):
    """Union of the stored year file and the new bars, newest value winning a duplicated timestamp
    (a re-fetched partial day is more complete than the copy on disk). Returns bars added."""
    path = DATA_DIR / symbol / f'{year}.csv'
    if path.exists():
        existing = pd.read_csv(path)
        existing['_ts'] = pd.to_datetime(existing['Date'], utc=True, format='ISO8601')
        before = existing['_ts'].nunique()
        combined = pd.concat([existing, fresh], ignore_index=True)
    else:
        before = 0
        combined = fresh
    # keep='last' → the freshly fetched row replaces the stored one for the same minute
    combined = combined.drop_duplicates(subset='_ts', keep='last').sort_values('_ts')
    path.parent.mkdir(parents=True, exist_ok=True)
    write_atomic(path, lambda tmp: combined.to_csv(tmp, index=False, columns=COLUMNS))
    return len(combined) - before


def write_atomic(path, write, attempts=REPLACE_ATTEMPTS):
    """Write via a sibling temp file, then replace.

    A year file is several hundred thousand rows; to_csv truncates the target and streams into it,
    so an interrupted write leaves a half-file and the history before that point is gone. os.replace
    is atomic on Windows and POSIX, so the real file is either the old one or the complete new one.
    """
    tmp = path.with_suffix(path.suffix + '.tmp')
    try:
        write(tmp)
        for attempt in range(1, attempts + 1):
            try:
                os.replace(tmp, path)
                break
            except PermissionError:
                if attempt == attempts:
                    raise
                time.sleep(0.2 * attempt)   # ~9s in all before giving up
    finally:
        tmp.unlink(missing_ok=True)


def write_json(path, payload, indent=None):
    """manifest.json and dates.json — small files the app fetches on every load. Replaced atomically
    like the year files, but if the replace keeps being refused while the file itself is writable
    (the dev server can keep a handle open after a browser drops a request, which blocks a replace
    but not a write), the text is written over it in place: one small write of text already built,
    and both files can be rebuilt from the year CSVs."""
    text = json.dumps(payload, indent=indent)
    try:
        write_atomic(path, lambda tmp: tmp.write_text(text), attempts=3)
    except PermissionError:
        with open(path, 'r+', encoding='utf-8') as f:
            f.write(text)
            f.truncate()


def jst_days(ts):
    """The calendar days UTC timestamps fall on at the project's display offset (JST)."""
    return set((pd.Series(ts) + pd.Timedelta(hours=OFFSET_HOURS)).dt.strftime('%Y-%m-%d'))


def write_dates(symbol, new_ts):
    """dates.json lists every trading day at the display offset. Bars are only ever added, so the
    new bars' days are unioned in; a missing file is rebuilt from every year file."""
    path = DATA_DIR / symbol / 'dates.json'
    if path.exists():
        days = set(json.loads(path.read_text())['dates'])
    else:
        days = set()
        for p in year_files(symbol):
            dates = pd.read_csv(p, usecols=['Date'])['Date']
            days |= jst_days(pd.to_datetime(dates, utc=True, format='ISO8601'))
    days |= jst_days(new_ts)
    payload = {'offsetHours': OFFSET_HOURS, 'dates': sorted(days)}
    write_json(path, payload)
    return len(payload['dates'])


def update_manifest(symbol, years):
    manifest = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {'tickers': []}
    meta = REGISTRY[symbol]
    entry = {
        'symbol': symbol, 'name': meta['name'], 'years': years,
        'dataPath': f'/data/{symbol}', 'type': meta['type'],
    }
    for i, t in enumerate(manifest['tickers']):
        if t['symbol'] == symbol:
            # Preserve any field the app added that this script doesn't manage.
            merged = {**t, **entry}
            if merged == t:
                return                              # unchanged: leave the file alone
            manifest['tickers'][i] = merged
            break
    else:
        manifest['tickers'].append(entry)
    write_json(MANIFEST, manifest, indent=2)


# ---------------------------------------------------------------------------
# Commands
# ---------------------------------------------------------------------------

def cmd_list():
    print(f'{"SYMBOL":<14} {"TYPE":<10} {"YEARS":<26} LAST BAR (UTC)')
    for symbol, meta in REGISTRY.items():
        years = [int(p.stem) for p in year_files(symbol)]
        span = f'{min(years)}-{max(years)}' if years else '-'
        last = last_bar(symbol)
        print(f'{symbol:<14} {meta["type"]:<10} {span:<26} {last if last is not None else "no data"}')


def run(symbol, start, end):
    """Fetch [start, end) and merge it a year at a time, so a multi-year backfill holds one year in
    memory and a failure keeps every year finished before it. Returns the years on disk."""
    meta = REGISTRY[symbol]
    print(f'\n{symbol}: fetching {start:%Y-%m-%d} .. {end:%Y-%m-%d}', flush=True)

    added, new_ts = 0, []
    for chunk_start, chunk_end in year_chunks(start, end):
        raw = fetch_range(meta['instrument'], chunk_start, chunk_end, symbol)
        if raw.empty:
            continue
        fresh = to_rows(raw, meta.get('price_decimals', 3), meta.get('vol_decimals', 3))
        # Neighbouring months share their boundary bar and the last can overrun: keep this year's.
        fresh = fresh[(fresh['_ts'] >= chunk_start) & (fresh['_ts'] < chunk_end)]
        if fresh.empty:
            continue
        added += merge_year(symbol, chunk_start.year, fresh)
        new_ts.append(fresh['_ts'])

    years = sorted(int(p.stem) for p in year_files(symbol))
    if not years:
        print(f'  {symbol}: Dukascopy has no bars in this range')
        return years
    if added or not (DATA_DIR / symbol / 'dates.json').exists():
        write_dates(symbol, pd.concat(new_ts) if new_ts else [])
    if added == 0:
        print(f'  {symbol}: Already up to date (last bar {last_bar(symbol)})')
    else:
        print(f'  {symbol}: +{added} new -> last bar {last_bar(symbol)}')
    return years


def run_all(jobs, end, workers):
    """Download on a small thread pool. Results are collected in job order, so new manifest entries
    are appended in registry order however the downloads finish (the app's picker lists symbols in
    manifest order). Returns the symbols that failed."""
    failed = []
    pool = ThreadPoolExecutor(max_workers=max(1, workers))
    futures = [(symbol, pool.submit(run, symbol, start, end)) for symbol, start in jobs]
    try:
        for symbol, future in futures:
            while not future.done():
                wait([future], timeout=1)           # short waits so Ctrl+C gets through on Windows
            try:
                years = future.result()
            except Stopped:
                continue
            except Exception as e:                  # noqa: BLE001 - report it, carry on with the rest
                failed.append(symbol)
                print(f'  {symbol}: FAILED ({type(e).__name__}: {e})', flush=True)
                continue
            if years:
                try:
                    update_manifest(symbol, years)
                except OSError as e:
                    # The bars are on disk and --update writes the entry next time; one locked
                    # manifest must not stop the rest of the run.
                    failed.append(symbol)
                    print(f'  {symbol}: not added to manifest.json ({type(e).__name__}: {e})', flush=True)
    except KeyboardInterrupt:
        STOP.set()
        print('\nStopping at the next month boundary. Finished years are kept; --update resumes.',
              flush=True)
        pool.shutdown(wait=True, cancel_futures=True)
        sys.exit(1)
    pool.shutdown()
    return failed


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--list', action='store_true', help='show the registry and what is on disk')
    ap.add_argument('--update', action='store_true', help='resume each instrument from its last bar')
    ap.add_argument('--indices', action='store_true', help='limit to the index instruments')
    ap.add_argument('--forex', action='store_true', help='limit to the forex pairs')
    ap.add_argument('--symbol', help='limit to these symbols, comma-separated, e.g. JP225_DUKA,EURUSD_DUKA')
    ap.add_argument('--start', help='backfill start date, YYYY-MM-DD (ignored by --update)')
    ap.add_argument('--end', help='stop at this date, YYYY-MM-DD (default: now)')
    ap.add_argument('--reverse', action='store_true', help='process the instruments in reverse order')
    ap.add_argument('--workers', type=int, default=4, help='instruments downloaded in parallel (default 4)')
    args = ap.parse_args()

    if args.list:
        cmd_list()
        return

    if args.symbol:
        symbols = [s.strip() for s in args.symbol.split(',') if s.strip()]
        unknown = [s for s in symbols if s not in REGISTRY]
        if unknown:
            sys.exit(f'Unknown symbol(s): {", ".join(unknown)}. See --list for the registry.')
    else:
        symbols = list(REGISTRY)
        if args.indices or args.forex:
            symbols = [s for s in symbols if (args.indices and REGISTRY[s]['index'])
                       or (args.forex and REGISTRY[s]['type'] == 'forex')]

    now = datetime.now(timezone.utc)
    end = datetime.strptime(args.end, '%Y-%m-%d').replace(tzinfo=timezone.utc) if args.end else now

    if not args.update and not args.start:
        sys.exit('Pass --update to resume from disk, or --start YYYY-MM-DD for a full backfill.')

    if args.update:
        # Only instruments that already have data — a full backfill is an explicit --start.
        jobs = []
        for symbol in symbols:
            last = last_bar(symbol)
            if last is None:
                print(f'{symbol}: no data on disk, skipping (use --start for a first pull)')
                continue
            # Re-fetch the whole of the last stored day: it is usually partial.
            start = last.normalize().to_pydatetime()
            if start >= end:
                print(f'{symbol}: Already up to date')
                continue
            jobs.append((symbol, start))
    else:
        start = datetime.strptime(args.start, '%Y-%m-%d').replace(tzinfo=timezone.utc)
        jobs = [(symbol, start) for symbol in symbols]
    if args.reverse:
        jobs.reverse()

    failed = run_all(jobs, end, args.workers)
    if failed:
        print(f'\n{len(failed)} failed: {", ".join(failed)}. Years finished before a failure are kept;\n'
              f'retry with: python tools/duka_download.py --update --symbol {",".join(failed)}')
        sys.exit(1)
    print('\nDone. Hard-refresh the app to pick up the new bars.')


if __name__ == '__main__':
    main()
