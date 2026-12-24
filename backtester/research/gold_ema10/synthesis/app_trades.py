"""
Build the importer input for the app: the recommended configuration's trades over the held-out
period, with exits resolved at a 2R take profit and tags describing each trade's context.

  Recommended configuration: 3m chart, 10 EMA, trail entry, stop = signal candle high/low
  -/+ 0.10 x ATR14, 1m price-path rule for same-minute fills, fills 06:00-10:00 London,
  2025-01-01 -> 2026-09-21 (never used for tuning).

  python synthesis/app_trades.py   -> output/app_import_trades.pkl (+ .csv for inspection)
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evaluate as V  # noqa: E402

E = V.E
TP = 2.0
MODE = 'trail'
STOP = 'candle_b10_path'
TOUCH = ('bounce', 'sweep', 'reclaim')
LEVEL_TAGS = {'PDH': 'PDH', 'PDL': 'PDL', 'PDO': 'PDO', 'PDC': 'PDC', 'PWH': 'PWH', 'PWL': 'PWL',
              'PWO': 'PWO', 'PWC': 'PWC', 'DO': 'Day open', 'WO': 'Week open', 'MO': 'Month open',
              'ASH': 'Asia H', 'ASL': 'Asia L', 'PMH': 'PMH', 'PML': 'PML', 'PMC': 'PMC'}
HOW_TAGS = {'bounce': 'Level bounce', 'sweep': 'Level sweep', 'reclaim': 'Level reclaim'}


def main():
    m1 = E.load_m1()
    trades, _ = E.load_universe(3, 10)
    t = trades[(trades['mode'] == MODE) & trades['is_oos'] &
               (trades['lon_min'] >= 360) & (trades['lon_min'] < 600)].copy()
    oc = V.load_stop_outcomes(STOP).set_index('trade_id').reindex(t['trade_id'])
    feats = V.load_features(('levels', 'zones', 'trend')).reindex(t['trade_id'])
    t = t.reset_index(drop=True)
    oc = oc.reset_index()
    feats = feats.reset_index()
    ok = np.isfinite(oc['mfe_eod']).to_numpy()
    t, oc, feats = t[ok].reset_index(drop=True), oc[ok].reset_index(drop=True), feats[ok].reset_index(drop=True)

    d = t['dir'].to_numpy()
    fill = t['fill_px'].to_numpy()
    risk = oc['risk'].to_numpy()
    stop = oc['stop_px'].to_numpy()
    k0 = t['fill_k'].to_numpy()
    fill_ts = m1['ts'][k0]
    sess_end_k = m1['sess_end_idx'][k0]

    hit = oc['mfe_eod'].to_numpy() >= TP
    stopped = oc['stopped_eod'].to_numpy().astype(bool) & ~hit
    t_tp = oc[f't_{TP:g}R'].to_numpy()
    t_stop = oc['t_stop'].to_numpy()

    exit_ts = np.where(hit, fill_ts + np.nan_to_num(t_tp) * 60,
               np.where(stopped, fill_ts + np.nan_to_num(t_stop) * 60, m1['ts'][sess_end_k])).astype(np.int64)
    r_mult = np.where(hit, TP, np.where(stopped, oc['r_stop'].to_numpy(), oc['rclose_eod'].to_numpy()))
    exit_px = fill + d * r_mult * risk
    reason = np.where(hit, 'take_profit', np.where(stopped, 'stop_loss', 'timeout'))

    # in-trade excursions from the 1m bars, fill bar through exit bar (the app includes the exit
    # bar's full range). On the fill bar only the part after the fill counts on the adverse side:
    # the path rule placed any deeper wick before the fill, so use that bar's close instead.
    exit_k = np.searchsorted(m1['ts'], exit_ts)
    mfe_usd, mae_usd = np.empty(len(t)), np.empty(len(t))
    stopped_on_fill = oc['amb_fill'].to_numpy() == 1
    for i in range(len(t)):
        a, b = k0[i], exit_k[i] + 1
        hi, lo = m1['h'][a:b], m1['l'][a:b]
        if d[i] == 1:
            mfe_usd[i] = max(hi.max() - fill[i], 0.0)
            adverse_lo = lo.min() if (stopped_on_fill[i] or b - a == 1) else min(m1['c'][a], lo[1:].min())
            mae_usd[i] = max(fill[i] - adverse_lo, 0.0)
        else:
            mfe_usd[i] = max(fill[i] - lo.min(), 0.0)
            adverse_hi = hi.max() if (stopped_on_fill[i] or b - a == 1) else max(m1['c'][a], hi[1:].max())
            mae_usd[i] = max(adverse_hi - fill[i], 0.0)
        if reason[i] == 'stop_loss':
            mae_usd[i] = max(mae_usd[i], abs(fill[i] - exit_px[i]))

    long = d == 1
    pattern, zones, inter = [], [], []
    for i in range(len(t)):
        p = ['10EMA trail']
        if feats.at[i, 'trend_15_stack_align'] == 'with' and bool(feats.at[i, 'trend_15_pb9']):
            p.append('15m trend PB')
        z = [name for key, name in LEVEL_TAGS.items() if feats.at[i, f'lvl_ny_{key}'] in TOUCH]
        if feats.at[i, 'zone_15_any']:
            z.append('15m Demand' if long[i] else '15m Supply')
        if feats.at[i, 'zone_30_any']:
            z.append('30m Demand' if long[i] else '30m Supply')
        x = []
        how = feats.at[i, 'lvl_ny_any']
        if how in HOW_TAGS:
            x.append(HOW_TAGS[how])
        if feats.at[i, 'zone_any_fresh']:
            x.append('1st Touch')
        if feats.at[i, 'zone_ob_30_room_R'] >= 10:
            x.append('Open air')
        al = feats.at[i, 'trend_30_slope_align']
        if al == 'with':
            x.append('With 30m trend')
        elif al == 'against':
            x.append('Against 30m trend')
        pattern.append(p)
        zones.append(z)
        inter.append(x)

    max_r = np.clip(oc['mfe_eod'].to_numpy(), 0, E.MAX_R_CAP)
    comment = [f'10EMA trail. Stop 0.1 ATR {"below the signal candle low" if long[i] else "above the signal candle high"}, '
               f'TP {TP:g}R. Max {max_r[i]:.1f}R before the stop. Backtest id {t.at[i, "trade_id"]}'
               for i in range(len(t))]
    out = pd.DataFrame({
        'trade_id': t['trade_id'], 'direction': np.where(long, 'long', 'short'),
        'fill_ts': fill_ts.astype(np.int64), 'fill_px': fill.round(3), 'stop_px': stop.round(3),
        'tp_px': (fill + d * TP * risk).round(3), 'exit_ts': exit_ts, 'exit_px': exit_px.round(3),
        'close_reason': reason, 'r_multiple': r_mult.round(4), 'max_r': max_r.round(4),
        'mfe_usd': mfe_usd.round(3), 'mae_usd': mae_usd.round(3),
        'pattern_tags': pattern, 'zone_tags': zones, 'interaction_tags': inter, 'comment': comment,
    })
    path = E.OUT_DIR / 'app_import_trades.pkl'
    out.to_pickle(path)
    out.to_csv(path.with_suffix('.csv'), index=False)
    print(f'{len(out):,} trades -> {path}')
    print(out['close_reason'].value_counts().to_dict(), f"mean R {out['r_multiple'].mean():+.3f}")
    tags = pd.Series([x for col in ('pattern_tags', 'zone_tags', 'interaction_tags') for row in out[col] for x in row])
    print(tags.value_counts().to_string())


if __name__ == '__main__':
    main()
