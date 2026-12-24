"""
Build (and cache) a trade universe: every 10-EMA pullback fill for one chart timeframe and EMA
length, all entry modes, both directions, with outcomes for every stop type.

  python build_universe.py                 # 3m chart, 10 EMA (the main study)
  python build_universe.py --tf 5 --ema 10
  python build_universe.py --tf 3 --ema 9
"""
import argparse
import time

import engine as E


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--tf', type=int, default=3)
    ap.add_argument('--ema', type=int, default=10)
    args = ap.parse_args()

    t0 = time.time()
    m1 = E.load_m1()
    print(f'1m bars: {len(m1["ts"]):,} ({time.time() - t0:.1f}s)', flush=True)
    trades, outcomes = E.build_universe(args.tf, args.ema, m1=m1)
    path = E.save_universe(trades, outcomes, args.tf, args.ema)
    print(f'{len(trades):,} fills, {len(outcomes):,} outcome rows -> {path} ({time.time() - t0:.0f}s)')


if __name__ == '__main__':
    main()
