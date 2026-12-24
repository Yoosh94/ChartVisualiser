"""
Build features/stops.pkl end to end: one row per trade of output/universe_3m_ema10.pkl, indexed by
trade_id. NONE of these columns is an entry filter:

  stops_out_*  : outcome measures from the path after the fill (lookahead if used as a filter)
  stops_diag_* : fill-minute diagnostics, known only once the fill 1m bar has closed

Heat measures use a wide reference stop 3 x ATR14 (signal bar) below/above the fill, the path to the
end of the session, and the 1m path heuristic for the fill bar (see heat.py); all in ATR units.

  python agents/stops/build_features.py
"""
import numpy as np
import pandas as pd

import common as C
import heat

COLS = {
    # outcome measures
    'path_heat_1': 'stops_out_heat_1atr',
    'path_heat_2': 'stops_out_heat_2atr',
    'path_heat_3': 'stops_out_heat_3atr',
    'path_heatrel_1': 'stops_out_heatrel_1atr',
    'path_heatrel_2': 'stops_out_heatrel_2atr',
    'path_heatrel_3': 'stops_out_heatrel_3atr',
    'path_t_1': 'stops_out_t_1atr',
    'path_t_2': 'stops_out_t_2atr',
    'path_t_3': 'stops_out_t_3atr',
    'path_mfe': 'stops_out_ref_mfe_atr',
    'path_mae': 'stops_out_ref_mae_atr',
    'path_stopped': 'stops_out_ref_stopped',
    # fill-minute diagnostics
    'low_first': 'stops_diag_fill_low_first',
    'high_first': 'stops_diag_fill_high_first',
    'cancel': 'stops_diag_path_cancel',
}


def main():
    ctx = C.Ctx(with_outcomes=False)
    h = heat.per_trade(ctx)
    f = h[list(COLS)].rename(columns=COLS)
    f.index.name = 'trade_id'
    for c in ('stops_out_ref_stopped', 'stops_diag_fill_low_first', 'stops_diag_fill_high_first',
              'stops_diag_path_cancel'):
        f[c] = f[c].astype(bool)
    for c in f.columns:
        if f[c].dtype == np.float64:
            f[c] = f[c].astype(np.float32)
    assert len(f) == len(ctx.trades) and f.index.is_unique
    assert (f.index.to_numpy() == ctx.trades['trade_id'].to_numpy()).all()
    out = C.FEATURES / 'stops.pkl'
    f.to_pickle(out)
    print(f'{out}: {f.shape}')
    print(f.describe().T.round(3).to_string())


if __name__ == '__main__':
    main()
