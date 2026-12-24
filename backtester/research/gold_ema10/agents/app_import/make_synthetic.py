"""A handful of realistic TEST trades for the importer's end-to-end check — not the real trade set.

Takes real fills from the 3m / 10-EMA universe (candle_b10 stop) and gives each a simple exit on the
real 1m bars, simulated the engine's conservative way: within a bar the stop is checked first (a fill
bar that touches the stop exits at the stop), then a 2R take-profit, else out at the close of the
session's last bar ("eod"). One trade per case the importer has to get right:
    tp      long filled in BST (London = UTC+1) that reaches 2R
    stop    short filled in GMT that is stopped out
    eod     trail-mode trade that is neither stopped nor at 2R by the session close
    sunday  a fill in the Sunday-evening session open (filed under Monday by the app)

    python make_synthetic.py            -> e2e/synthetic_trades.pkl and .csv
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1]))
import engine  # noqa: E402

OUT = HERE / 'e2e'
TP_R = 2.0


def simulate(m1: dict, k0: int, fill_px: float, stop_px: float, d: int) -> dict:
    """Exit and in-trade excursions for one trade, in real (un-mirrored) prices."""
    end = int(m1['sess_end_idx'][k0])
    risk = d * (fill_px - stop_px)
    tp_px = fill_px + d * TP_R * risk
    mfe = mae = 0.0
    for k in range(k0, end + 1):
        o, h, l, c = (float(m1[x][k]) for x in ('o', 'h', 'l', 'c'))
        fav, adv = (h - fill_px, fill_px - l) if d == 1 else (fill_px - l, h - fill_px)
        stop_hit = (l <= stop_px) if d == 1 else (h >= stop_px)
        if stop_hit:                                     # checked first: the bar's extreme is ignored
            px = stop_px if k == k0 else (min(stop_px, o) if d == 1 else max(stop_px, o))
            return dict(exit_k=k, exit_px=px, reason='stop', tp_px=tp_px,
                        mfe=mfe, mae=max(mae, d * (fill_px - px)))
        mfe, mae = max(mfe, fav), max(mae, adv)
        if (h >= tp_px) if d == 1 else (l <= tp_px):
            return dict(exit_k=k, exit_px=tp_px, reason='tp', tp_px=tp_px, mfe=mfe, mae=mae)
    return dict(exit_k=end, exit_px=float(m1['c'][end]), reason='eod', tp_px=tp_px, mfe=mfe, mae=mae)


def main() -> None:
    trades, outcomes = engine.load_universe(3, 10)
    o = outcomes[outcomes['stop_type'] == 'candle_b10'][['trade_id', 'stop_px', 'risk', 'mfe_eod',
                                                        'stopped_eod', 't_2R', 'amb_fill']]
    del outcomes
    v = trades.merge(o, on='trade_id')
    del trades, o
    london = pd.to_datetime(v['fill_ts'], unit='s', utc=True).dt.tz_convert('Europe/London')
    bst = london.dt.strftime('%z') == '+0100'
    window = v['lon_min'].between(360, 599)
    clean = (v['amb_fill'] == 0) & (v['risk'] > 0.5)
    picks = {
        'tp': v[(v['mode'] == 'fixed') & (v['dir'] == 1) & bst & window & clean
                & v['t_2R'].notna() & (london.dt.year == 2025)].iloc[40],
        'stop': v[(v['mode'] == 'fixed') & (v['dir'] == -1) & ~bst & window & clean
                  & v['t_2R'].isna() & (v['stopped_eod'] == 1) & (london.dt.year == 2026)].iloc[5],
        # rare inside 06:00-10:00 (most trades are stopped or reach 2R by the close), so any time
        'eod': v[(v['mode'] == 'trail') & clean & v['t_2R'].isna()
                 & (v['stopped_eod'] == 0) & (london.dt.year == 2025)].iloc[0],
        'sunday': v[(v['lon_dow'] == 6) & clean & (v['mode'] == 'next')].iloc[-1],
    }
    tags = {
        'tp': (['10EMA fixed'], ['PDH', '15m Demand'], ['Bounce', 'With 15m trend']),
        'stop': (['10EMA fixed'], ['Asia L'], ['Sweep']),
        'eod': (['10EMA trail', '15m trend PB'], [], ['Against 15m trend']),
        'sunday': (['10EMA next'], ['Week open'], ['Fresh zone']),
    }
    m1 = engine.load_m1()
    rows = []
    for case, t in picks.items():
        k0, d = int(t['fill_k']), int(t['dir'])
        s = simulate(m1, k0, float(t['fill_px']), float(t['stop_px']), d)
        risk = d * (t['fill_px'] - t['stop_px'])
        pattern, zone, interaction = tags[case]
        rows.append({
            'trade_id': t['trade_id'],
            'direction': 'long' if d == 1 else 'short',
            'fill_ts': int(t['fill_ts']),
            'fill_px': float(t['fill_px']),
            'stop_px': float(t['stop_px']),
            'tp_px': s['tp_px'],
            'exit_ts': int(m1['ts'][s['exit_k']]),
            'exit_px': s['exit_px'],
            'close_reason': s['reason'],
            'r_multiple': d * (s['exit_px'] - t['fill_px']) / risk,
            'max_r': float(t['mfe_eod']),
            'mfe_usd': s['mfe'],
            'mae_usd': s['mae'],
            'pattern_tags': pattern,
            'zone_tags': zone,
            'interaction_tags': interaction,
            'comment': f'SYNTHETIC TEST ({case}) - not a real trade',
        })
    df = pd.DataFrame(rows)
    OUT.mkdir(exist_ok=True)
    df.to_pickle(OUT / 'synthetic_trades.pkl')
    df.to_csv(OUT / 'synthetic_trades.csv', index=False)
    with pd.option_context('display.width', 250, 'display.max_columns', 30):
        print(df.drop(columns=['comment']))
        print(pd.to_datetime(df['fill_ts'], unit='s', utc=True).dt.tz_convert('Europe/London'))


if __name__ == '__main__':
    main()
