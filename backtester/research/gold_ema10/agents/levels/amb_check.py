"""
amb_fill guard for the level findings (lead's request, relaying the timing agent).

The engine scores a 1m fill bar that also touches the stop as a full loss with max R 0 (amb_fill).
Its share varies by context, so a candle-stop difference of a few hundredths of R can be an
artefact. For the key level segments this reports
  - the ambiguous-fill share of the segment next to the rest of the trades,
  - E@1R / E@2R and the segment-minus-rest difference (session-bootstrap CI) under the three
    treatments of ambiguous fills in agents/timing/evalkit.amb_variant (imported read-only):
      pess = engine rule, mid = O-H-L-C path heuristic, opt = ambiguous fills removed,
  - the Q4 comparison (level stop vs candle_b10 on the same trades) under the same treatments.

  python amb_check.py      -> reports/levels_amb.csv
"""
from __future__ import annotations

import importlib.util

import numpy as np
import pandas as pd

import evalkit as K
import levels_lib as LL

_spec = importlib.util.spec_from_file_location('timing_evalkit', LL.ROOT / 'agents' / 'timing' / 'evalkit.py')
TK = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(TK)

TOUCH = ('bounce', 'sweep', 'reclaim')
VIEWS = (('candle_b10', 'fixed'), ('candle_b10', 'trail'), ('pivot', 'fixed'))
SEGMENTS = {
    'ny DO touch': lambda df: df['lvl_ny_DO'].astype(str).isin(TOUCH).to_numpy(),
    'ldn DO touch': lambda df: df['lvl_ldn_DO'].astype(str).isin(TOUCH).to_numpy(),
    'ny prevday touch': lambda df: df['lvl_ny_fam_prevday'].astype(str).isin(TOUCH).to_numpy(),
    'ldn prevday touch': lambda df: df['lvl_ldn_fam_prevday'].astype(str).isin(TOUCH).to_numpy(),
    'ny prevday sweep': lambda df: (df['lvl_ny_fam_prevday'].astype(str) == 'sweep').to_numpy(),
    'ny opens touch': lambda df: df['lvl_ny_fam_opens'].astype(str).isin(TOUCH).to_numpy(),
    'ny any touch': lambda df: df['lvl_ny_any'].astype(str).isin(TOUCH).to_numpy(),
}
OOS_SEGMENTS = ('ny DO touch', 'ldn DO touch')     # OOS only for what was recommended/tested


def seg_rows(df_pess: pd.DataFrame, period: str, view: str, names) -> list[dict]:
    rows = []
    amb_all = float(df_pess['amb_fill'].mean())
    for variant in TK.AMB_VARIANTS:
        df = TK.amb_variant(df_pess, variant).reset_index(drop=True)
        bt = K.Boot(df)
        r1, r2 = K.tp_r(df, 1.0), K.tp_r(df, 2.0)
        for name in names:
            m = SEGMENTS[name](df)
            mp = SEGMENTS[name](df_pess)
            rec = {'period': period, 'view': view, 'segment': name, 'amb_variant': variant,
                   'n': int(m.sum()), 'amb_seg': float(df_pess['amb_fill'].to_numpy()[mp].mean()),
                   'amb_rest': float(df_pess['amb_fill'].to_numpy()[~mp].mean()), 'amb_all': amb_all,
                   'e1': float(np.nanmean(r1[m])), 'e2': float(np.nanmean(r2[m]))}
            for tp, r in ((1, r1), (2, r2)):
                bs, br = bt.means(r, m), bt.means(r, ~m)
                rec[f'd{tp}'] = float(np.nanmean(r[m]) - np.nanmean(r[~m]))
                rec[f'd{tp}_lo'], rec[f'd{tp}_hi'] = (float(v) for v in np.nanpercentile(bs - br, [2.5, 97.5]))
            rows.append(rec)
        # baseline row for the variant
        rows.append({'period': period, 'view': view, 'segment': 'all (baseline)', 'amb_variant': variant,
                     'n': len(df), 'amb_seg': amb_all, 'amb_all': amb_all,
                     'e1': float(np.nanmean(r1)), 'e2': float(np.nanmean(r2))})
    return rows


def stop_rows(V: K.Views, m1: dict) -> list[dict]:
    """Q4 under each ambiguous-fill treatment: level stop vs candle_b10 on the same trades."""
    rows = []
    for conv in LL.CONVENTIONS:
        lst = pd.read_pickle(LL.ROOT / 'agents' / 'levels' / 'cache' / f'lstop_{conv}.pkl')
        oc = lst[lst['stop_type'] == 'lvl_near'].drop(columns='stop_type')
        for oos in (False, True):
            base = V.get('candle_b10', 'fixed')
            base = base[(base['lon_min'] >= K.FOCUS[0]) & (base['lon_min'] < K.FOCUS[1])
                        & (base['is_oos'] == oos) & base['trade_id'].isin(set(oc['trade_id']))]
            level = base[list(V.trades.columns)].merge(oc, on='trade_id', how='inner')
            for stop, df0 in (('candle_b10', base), ('level', level)):
                df0 = TK.add_fill_bar(df0.reset_index(drop=True), m1)
                for variant in TK.AMB_VARIANTS:
                    df = TK.amb_variant(df0, variant).reset_index(drop=True)
                    bt = K.Boot(df)
                    s = K.seg_stats(df, None, bt, ci_tps=(1.0, 2.0))
                    rows.append({'period': 'OOS' if oos else 'IS', 'view': 'fixed', 'conv': conv,
                                 'segment': 'Q4: any interaction', 'stop': stop, 'amb_variant': variant,
                                 'n': s['n'], 'amb_all': float(df0['amb_fill'].mean()),
                                 'e1': s['e1'], 'e1_lo': s['e1_lo'], 'e1_hi': s['e1_hi'],
                                 'e2': s['e2'], 'e2_lo': s['e2_lo'], 'e2_hi': s['e2_hi']})
    return rows


def main():
    V = K.Views()
    m1 = LL.E.load_m1()
    rows = []
    for st, mode in VIEWS:
        full = V.get(st, mode)
        for oos in (False, True):
            df = full[(full['lon_min'] >= K.FOCUS[0]) & (full['lon_min'] < K.FOCUS[1])
                      & (full['is_oos'] == oos)].reset_index(drop=True)
            df = TK.add_fill_bar(df, m1)
            names = OOS_SEGMENTS if oos else tuple(SEGMENTS)
            rows += seg_rows(df, 'OOS' if oos else 'IS', f'{mode}/{st}', names)
    rows += stop_rows(V, m1)
    res = pd.DataFrame(rows)
    out = LL.ROOT / 'reports' / 'levels_amb.csv'
    res.to_csv(out, index=False, float_format='%.4f')
    pd.set_option('display.width', 250)
    pd.set_option('display.max_rows', 300)
    seg = res[res['segment'] != 'Q4: any interaction']
    print(seg[['period', 'view', 'segment', 'amb_variant', 'n', 'amb_seg', 'amb_rest', 'e1', 'e2', 'd1', 'd1_lo',
               'd1_hi', 'd2']].round(3).to_string(index=False))
    q4 = res[res['segment'] == 'Q4: any interaction']
    print(q4[['period', 'conv', 'stop', 'amb_variant', 'n', 'amb_all', 'e1', 'e1_lo', 'e1_hi', 'e2', 'e2_lo',
              'e2_hi']].round(3).to_string(index=False))
    print('->', out)


if __name__ == '__main__':
    main()
