"""Test dukascopy-python library"""
import asyncio
try:
    loop = asyncio.get_event_loop()
except RuntimeError:
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)

from datetime import datetime, timedelta, timezone
import dukascopy_python
from dukascopy_python.instruments import INSTRUMENT_FX_MAJORS_EUR_USD

async def main():
    print(f'Library version: {dukascopy_python.__version__}')
    print(f'Available instruments: EUR/USD = {INSTRUMENT_FX_MAJORS_EUR_USD}')

    start = datetime(2026, 7, 27)
    end = datetime(2026, 7, 29)
    instrument = INSTRUMENT_FX_MAJORS_EUR_USD
    interval = 1  # 1 minute
    offer_side = dukascopy_python.OFFER_SIDE_BID

    print(f'\nFetching {instrument} from {start} to {end}...')
    try:
        df = await dukascopy_python.fetch(
            instrument,
            interval,
            dukascopy_python.TIME_UNIT_MINUTE,
            offer_side,
            start,
            end,
        )
        print(f'Result type: {type(df)}')
        print(f'Shape: {df.shape if hasattr(df, "shape") else "N/A"}')
        print(f'Columns: {list(df.columns) if hasattr(df, "columns") else "N/A"}')
        if hasattr(df, 'head'):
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

asyncio.run(main())
