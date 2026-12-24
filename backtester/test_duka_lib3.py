"""Test dukascopy-python library"""
import asyncio
try:
    loop = asyncio.get_event_loop()
except RuntimeError:
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)

from datetime import datetime
import dukascopy_python
from dukascopy_python.instruments import INSTRUMENT_FX_MAJORS_EUR_USD

print(f'Library: {dukascopy_python.__version__ if hasattr(dukascopy_python, "__version__") else "unknown"}')

start = datetime(2026, 7, 27)
end = datetime(2026, 7, 29, 12, 0, 0)

print(f'Fetching EUR/USD 1-min from {start} to {end}...')
print(f'Interval key: {dukascopy_python.INTERVAL_MIN_1}')
print(f'Time unit: {dukascopy_python.TIME_UNIT_MIN}')
try:
    df = dukascopy_python.fetch(
        INSTRUMENT_FX_MAJORS_EUR_USD,
        dukascopy_python.INTERVAL_MIN_1,
        dukascopy_python.TIME_UNIT_MIN,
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
    print(f'\nDtypes:')
    print(df.dtypes)
except Exception as e:
    print(f'ERROR: {type(e).__name__}: {e}')
    import traceback
    traceback.print_exc()
