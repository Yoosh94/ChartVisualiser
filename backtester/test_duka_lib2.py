"""Test dukascopy-python library (synchronous)"""
import sys, inspect, asyncio
from datetime import datetime, timedelta, timezone

try:
    loop = asyncio.get_event_loop()
except RuntimeError:
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)

import dukascopy_python
from dukascopy_python.instruments import INSTRUMENT_FX_MAJORS_EUR_USD

print('dukascopy_python attrs:', [a for a in dir(dukascopy_python) if not a.startswith('_')])
print('TIME_UNIT attrs:', [a for a in dir(dukascopy_python) if 'TIME' in a.upper()])

# Check if fetch is async
print(f'fetch is coroutine: {inspect.iscoroutinefunction(dukascopy_python.fetch)}')

# Try calling it
start = datetime(2026, 7, 27)
end = datetime(2026, 7, 29, 12, 0, 0)

print(f'\nFetching EUR/USD 1-min from {start} to {end}...')
try:
    df = dukascopy_python.fetch(
        INSTRUMENT_FX_MAJORS_EUR_USD,
        1,
        dukascopy_python.TIME_UNIT_MINUTE,
        dukascopy_python.OFFER_SIDE_BID,
        start,
        end,
    )
    print(f'Success! Shape: {df.shape}')
    print(f'Columns: {list(df.columns)}')
    print(f'\nFirst 3 rows:')
    print(df.head(3))
    print(f'\nLast 3 rows:')
    print(df.tail(3))
    print(f'\nData types:')
    print(df.dtypes)
except Exception as e:
    print(f'ERROR: {type(e).__name__}: {e}')
    import traceback
    traceback.print_exc()
