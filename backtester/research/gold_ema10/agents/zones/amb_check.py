"""
amb_fill guard for the zones findings. The engine scores a 1m fill bar that also touches the stop
as a full loss with max R 0 (amb_fill = 1); its share varies by context, so candle-stop
differences below ~0.04R can be artefacts of that rule.

  python agents/zones/amb_check.py

- amb_fill share per segment for candle_b10 / pivot / zone stops, next to the baseline's
- candle_b10 expectancy under the three treatments of ambiguous fills in agents/timing/evalkit.py
  (pess = engine rule, mid = O-H-L-C path heuristic, opt = every ambiguous fill removed), and the
  segment-minus-rest difference with a paired session-bootstrap CI under each
- the two recommended segments on stop_type='pivot' (IS, and OOS as they were already OOS-tested)
Writes reports/zones_amb.csv and agents/zones/amb_tables.md.
"""
from __future__ import annotations

import sys

import numpy as np
import pandas as pd

import stats as S
import zonelib as Z
from analyze import RECOMMENDED

sys.path.insert(0, str(Z.ROOT / 'agents' / 'timing'))
import evalkit as EK  # noqa: E402  (timing agent's module, imported read-only)

E = Z.E
KEYS = [(d, tf) for d in Z.DEFS for tf in Z.TFS]


def segments():
    segs = [('baseline', lambda x: pd.Series(True, index=x.index)),
            ('no zone touched', lambda x: ~x['zone_any']),
            ('zone_any', lambda x: x['zone_any'])]
    segs += [(f'{d} {tf}m', (lambda x, p=f'zone_{d}_{tf}': x[p])) for d, tf in KEYS]
    segs += [('pivot 30m fresh', lambda x: x['zone_pivot_30'] & x['zone_pivot_30_fresh']),
             ('open air (ob 30m room >= 10R)', lambda x: x['zone_ob_30_room_R'] >= 10)]
    return segs


def e_tp(df, tp):
    return E.tp_outcome_r(df, tp) if len(df) else np.array([np.nan])


def diff(booter, a, b, tp):
    """(point, lo, hi) of mean R(a) - mean R(b) at a TP, paired session bootstrap."""
    ra, rb = e_tp(a, tp), e_tp(b, tp)
    d = booter.diff_ci(ra, a['sess_ny'].to_numpy(), rb, b['sess_ny'].to_numpy())
    return float(d[0, 0]), float(d[1, 0]), float(d[2, 0])


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    m1 = E.load_m1()
    views = S.load()
    views = {k: EK.add_fill_bar(v, m1) for k, v in views.items()}
    booter = EK.Booter(np.concatenate([v['sess_ny'].to_numpy() for v in views.values()]))
    oc_zone = pd.read_pickle(Z.HERE / 'zone_stop_outcomes.pkl')[['trade_id', 'stop_type', 'amb_fill']]
    rows, out = [], []

    # A. amb_fill share per segment, IS 06-10
    b10f = views[('candle_b10', 'fixed')]
    lines = ['| segment | n (fixed) | amb candle_b10 fixed % | amb candle_b10 trail % | amb pivot fixed % | amb zone stop fixed % |',
             '|---|---|---|---|---|---|']
    for lab, fn in segments():
        cells = []
        for key in [('candle_b10', 'fixed'), ('candle_b10', 'trail'), ('pivot', 'fixed')]:
            v = views[key]
            f = v[~v['is_oos'] & v['focus']]
            cells.append(f[fn(f)]['amb_fill'].mean())
        f = b10f[~b10f['is_oos'] & b10f['focus']]
        seg = f[fn(f)]
        zamb = ''
        if lab.endswith('m') and lab.split()[0] in Z.DEFS:
            d, tf = lab.split()[0], lab.split()[1][:-1]
            z = oc_zone[oc_zone['stop_type'] == f'zone_{d}_{tf}']
            zamb = f"{100 * z[z['trade_id'].isin(seg['trade_id'])]['amb_fill'].mean():.2f}"
        lines.append(f'| {lab} | {len(seg)} | {100 * cells[0]:.2f} | {100 * cells[1]:.2f} | {100 * cells[2]:.2f} | {zamb} |')
        rows.append({'table': 'amb_share_is', 'segment': lab, 'n': len(seg), 'amb_b10_fixed': cells[0],
                     'amb_b10_trail': cells[1], 'amb_pivot_fixed': cells[2]})
    out.append('## A. amb_fill share, IS, fills 06:00-10:00\n\n' + '\n'.join(lines))

    # B. candle_b10 fixed under the three treatments, segment and segment - rest, IS 06-10
    lines = ['| segment | E[TP1] pess / mid / opt | E[TP2] pess / mid / opt | seg − rest at TP1: pess / mid / opt [95% CI of mid] | seg − rest at TP2: pess / mid / opt [95% CI of mid] |',
             '|---|---|---|---|---|']
    f0 = b10f[~b10f['is_oos'] & b10f['focus']]
    for lab, fn in segments():
        m = fn(f0).to_numpy()
        e = {tp: [] for tp in (1.0, 2.0)}
        dd = {tp: [] for tp in (1.0, 2.0)}
        for var in EK.AMB_VARIANTS:
            seg, rest = EK.amb_variant(f0[m], var), EK.amb_variant(f0[~m], var)
            for tp in (1.0, 2.0):
                e[tp].append(np.nanmean(e_tp(seg, tp)))
                dd[tp].append(diff(booter, seg, rest, tp) if lab != 'baseline' else (np.nan,) * 3)
            rows.append({'table': 'amb_variants_is', 'segment': lab, 'variant': var, 'n': len(seg),
                         'E1': e[1.0][-1], 'E2': e[2.0][-1], 'diff1': dd[1.0][-1][0],
                         'diff1_lo': dd[1.0][-1][1], 'diff1_hi': dd[1.0][-1][2], 'diff2': dd[2.0][-1][0],
                         'diff2_lo': dd[2.0][-1][1], 'diff2_hi': dd[2.0][-1][2]})

        def fmt_d(tp):
            if lab == 'baseline':
                return ''
            pts = ' / '.join(f'{x[0]:+.3f}' for x in dd[tp])
            mid = dd[tp][1]
            return f'{pts} [{mid[1]:+.2f}, {mid[2]:+.2f}]'
        lines.append(f"| {lab} | {' / '.join(f'{x:+.3f}' for x in e[1.0])} | "
                     f"{' / '.join(f'{x:+.3f}' for x in e[2.0])} | {fmt_d(1.0)} | {fmt_d(2.0)} |")
    out.append('## B. candle_b10 fixed under the three ambiguous-fill treatments, IS, 06:00-10:00\n\n'
               + '\n'.join(lines))

    # C. recommended segments: pivot stop, and candle_b10 under the treatments, IS and OOS
    lines = ['| segment | sample | stop / treatment | mode | n | amb % | E[TP1] | E[TP2] | seg − rest TP1 [95% CI] | seg − rest TP2 [95% CI] |',
             '|---|---|---|---|---|---|---|---|---|---|']
    for lab, fn in RECOMMENDED.items():
        for oos in (False, True):
            for (st, mode), v in views.items():
                f = v[(v['is_oos'] == oos) & v['focus']]
                m = fn(f).to_numpy()
                vars_ = ('pess',) if st == 'pivot' else EK.AMB_VARIANTS
                for var in vars_:
                    seg, rest = EK.amb_variant(f[m], var), EK.amb_variant(f[~m], var)
                    d1, d2 = diff(booter, seg, rest, 1.0), diff(booter, seg, rest, 2.0)
                    tag = st if st == 'pivot' else f'{st} {var}'
                    lines.append(f"| {lab} | {'OOS' if oos else 'IS'} | {tag} | {mode} | {len(seg)} | "
                                 f"{100 * seg['amb_fill'].mean():.2f} | {np.nanmean(e_tp(seg, 1.0)):+.3f} | "
                                 f"{np.nanmean(e_tp(seg, 2.0)):+.3f} | {d1[0]:+.3f} [{d1[1]:+.2f}, {d1[2]:+.2f}] | "
                                 f"{d2[0]:+.3f} [{d2[1]:+.2f}, {d2[2]:+.2f}] |")
                    rows.append({'table': 'recommended', 'segment': lab, 'oos': oos, 'stop': st,
                                 'variant': var, 'mode': mode, 'n': len(seg), 'amb': seg['amb_fill'].mean(),
                                 'E1': np.nanmean(e_tp(seg, 1.0)), 'E2': np.nanmean(e_tp(seg, 2.0)),
                                 'diff1': d1[0], 'diff1_lo': d1[1], 'diff1_hi': d1[2],
                                 'diff2': d2[0], 'diff2_lo': d2[1], 'diff2_hi': d2[2]})
    out.append('## C. recommended segments: pivot stop and candle_b10 treatments, IS and OOS, 06:00-10:00\n\n'
               + '\n'.join(lines))

    pd.DataFrame(rows).to_csv(Z.ROOT / 'reports' / 'zones_amb.csv', index=False)
    text = '\n\n'.join(out)
    (Z.HERE / 'amb_tables.md').write_text(text, encoding='utf-8')
    print(text)


if __name__ == '__main__':
    main()
