"""
Export the study's results for use outside the report:
  output/gold_ema10_trades.csv    every 06:00-10:00 London fill (all entry modes) with outcomes + context
  output/gold_ema10_results.xlsx  headline, contexts, stops, exits, slots, years and the trade list

  python synthesis/export.py
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evaluate as V  # noqa: E402

E = V.E
REPORTS = E.ROOT / 'reports'
TOUCH = ('bounce', 'sweep', 'reclaim')


def trade_table() -> pd.DataFrame:
    trades, outcomes = E.load_universe(3, 10)
    t = trades[(trades['lon_min'] >= 360) & (trades['lon_min'] < 600)].copy()
    feats = V.load_features(('levels', 'zones', 'trend')).reindex(t['trade_id'])
    lon = lambda s: pd.to_datetime(s, unit='s', utc=True).dt.tz_convert(E.LONDON).dt.strftime('%Y-%m-%d %H:%M')
    out = pd.DataFrame({
        'trade_id': t['trade_id'].to_numpy(),
        'entry_mode': t['mode'].to_numpy(),
        'direction': np.where(t['dir'] == 1, 'long', 'short'),
        'signal_candle_london': lon(t['sig_ts']).to_numpy(),
        'fill_london': t['fill_lon'].to_numpy(),
        'year': t['year'].to_numpy(),
        'period': np.where(t['is_oos'], '2025-26 held out', '2020-24 tuning'),
        'entry_level': t['entry_level'].round(3).to_numpy(),
        'fill_price': t['fill_px'].round(3).to_numpy(),
        'signal_high': t['sig_h'].round(3).to_numpy(),
        'signal_low': t['sig_l'].round(3).to_numpy(),
        'ema10': t['ema_sig'].round(3).to_numpy(),
        'atr14_3m': t['atr_sig'].round(3).to_numpy(),
        'open_air_30m_ob': (feats['zone_ob_30_room_R'] >= 10).to_numpy(),
        'touched_day_open': feats['lvl_ny_DO'].isin(TOUCH).to_numpy(),
        'trend_30m_slope': feats['trend_30_slope_align'].to_numpy(),
        'level_touch_type': feats['lvl_ny_any'].to_numpy(),
        'prev_day_level': feats['lvl_ny_fam_prevday'].isin(TOUCH).to_numpy(),
        'prev_week_level': feats['lvl_ny_fam_prevweek'].isin(TOUCH).to_numpy(),
        'asia_level': feats['lvl_ny_fam_asia'].isin(TOUCH).to_numpy(),
        'open_level': feats['lvl_ny_fam_opens'].isin(TOUCH).to_numpy(),
        'prev_month_level': feats['lvl_ny_fam_prevmonth'].isin(TOUCH).to_numpy(),
        'sd_zone_touched': feats['zone_any'].to_numpy(),
    })
    for stop, label in (('candle_b10', 'candle'), ('candle_b10_path', 'candle_path'), ('pivot', 'pivot')):
        oc = (outcomes[outcomes['stop_type'] == stop] if stop in E.STOP_TYPES else V.load_stop_outcomes(stop))
        o = oc.set_index('trade_id').reindex(out['trade_id'])
        if label != 'candle_path':
            out[f'{label}_stop'] = o['stop_px'].round(3).to_numpy()
            out[f'{label}_risk_usd'] = o['risk'].round(3).to_numpy()
        out[f'{label}_max_r'] = o['mfe_eod'].round(3).to_numpy()
        out[f'{label}_stopped'] = o['stopped_eod'].to_numpy()
        out[f'{label}_r_at_2r_tp'] = E.tp_outcome_r(o.reset_index(), 2.0).round(3)
        for x in ('1R', '2R', '3R'):
            out[f'{label}_min_to_{x}'] = o[f't_{x}'].round(0).to_numpy()
        out[f'{label}_min_to_max'] = o['t_max'].round(0).to_numpy()
    return out.sort_values(['fill_london', 'entry_mode', 'direction']).reset_index(drop=True)


def main():
    trades = trade_table()
    csv = E.OUT_DIR / 'gold_ema10_trades.csv'
    trades.to_csv(csv, index=False)
    print(f'{csv} ({len(trades):,} rows)')

    sheets = {
        'Headline': REPORTS / 'synthesis_headline.csv',
        'Contexts': REPORTS / 'synthesis_combos.csv',
        'Contexts by year': REPORTS / 'synthesis_combos_years.csv',
        'Stops IS': REPORTS / 'stops_finalists_is.csv',
        'Stops OOS': REPORTS / 'stops_finalists_oos.csv',
        'Exits': REPORTS / 'stops_exits_grid.csv',
        'Time to target': REPORTS / 'timing_exit.csv',
        'Slots': REPORTS / 'timing_slots.csv',
        'Years': REPORTS / 'timing_year.csv',
        'Levels': REPORTS / 'levels_candidates.csv',
        'Zones': REPORTS / 'zones_segments.csv',
        'Trend': REPORTS / 'trend_q1_alignment.csv',
    }
    readme = [
        ['Gold 10 EMA pullback study (XAU/USD, 3m chart, 10 EMA), London time'],
        ['Data: Dukascopy bid 1-minute bars, 2020-01-02 to 2026-09-21. Gross R (no spread/commission).'],
        ['Tuning period 2020-24 (IS); held-out check 2025-01-01 to 2026-09-21 (OOS).'],
        ['Stops: candle = signal candle high/low -/+ 0.10 x ATR14; pivot = most recent confirmed 3m swing.'],
        ['candle_path = candle stop re-scored with the 1m price-path heuristic for same-minute fills.'],
        ['max_r = max favourable excursion in R before the stop or session end (22:00 London), capped at 20.'],
        ['r_at_2r_tp = R of a 2R take profit, else the stop, else marked at session end.'],
        ['min_to_xR = minutes from fill until price first reached +xR before the stop (blank = never).'],
        ['Full write-up: report/gold_ema10_report.html; per-agent reports in reports/*.md.'],
    ]
    xlsx = E.OUT_DIR / 'gold_ema10_results.xlsx'
    with pd.ExcelWriter(xlsx, engine='xlsxwriter') as xw:
        pd.DataFrame(readme).to_excel(xw, sheet_name='Read me', index=False, header=False)
        xw.sheets['Read me'].set_column(0, 0, 110)
        bold = xw.book.add_format({'bold': True, 'bg_color': '#EFEEE9', 'border': 0})
        for name, path in sheets.items():
            if not path.exists():
                print(f'  skip {name}: {path.name} missing')
                continue
            df = pd.read_csv(path)
            df.to_excel(xw, sheet_name=name, index=False)
            ws = xw.sheets[name]
            ws.freeze_panes(1, 0)
            for j, c in enumerate(df.columns):
                ws.write(0, j, c, bold)
                ws.set_column(j, j, max(10, min(28, len(str(c)) + 2)))
        trades.to_excel(xw, sheet_name='Trades', index=False)
        ws = xw.sheets['Trades']
        ws.freeze_panes(1, 2)
        for j, c in enumerate(trades.columns):
            ws.write(0, j, c, bold)
            ws.set_column(j, j, max(10, min(22, len(c) + 2)))
    print(f'{xlsx}')


if __name__ == '__main__':
    main()
