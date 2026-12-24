"""
Final tables for reports/zones.md (+ reports/zones_*.csv).

  python agents/zones/analyze.py

Everything is ranked on in-sample data (fills before 2025-01-01 London). OOS is computed only for
the configurations in RECOMMENDED, which were chosen on IS (explore.py, explore2.py, variants.py).
"""
from __future__ import annotations

import sys

import numpy as np
import pandas as pd

import stats as S
import zonelib as Z

E = Z.E
KEYS = [(d, tf) for d in Z.DEFS for tf in Z.TFS]
REPORTS = Z.ROOT / 'reports'
HITS_FULL = (0.5, 1, 1.5, 2, 3, 4, 5)
HITS_SHORT = (0.5, 1, 2, 3, 5)

# chosen on IS only
RECOMMENDED = {
    'fresh pivot_30 (first touch of a 30m swing candle)':
        lambda x: x['zone_pivot_30'] & x['zone_pivot_30_fresh'],
    'open air (no opposing ob_30 zone within 10R)':
        lambda x: x['zone_ob_30_room_R'] >= 10,
}


def seg_list(v: pd.DataFrame) -> list[tuple[str, pd.DataFrame]]:
    segs = [('baseline (all trades)', v), ('no zone touched', v[~v['zone_any']]),
            ('zone_any (any def, any tf)', v[v['zone_any']])]
    for d, tf in KEYS:
        segs.append((f'{d} {tf}m', v[v[f'zone_{d}_{tf}']]))
    for d in Z.DEFS:
        segs.append((f'{d} 15m or 30m', v[v[f'zone_{d}_15'] | v[f'zone_{d}_30']]))
    segs += [('any def, 15m', v[v['zone_15_any']]), ('any def, 30m', v[v['zone_30_any']]),
             ('15m and 30m both', v[v['zone_both_tf']])]
    return segs


def fresh_list(v):
    segs = []
    for d, tf in KEYS:
        p = f'zone_{d}_{tf}'
        z = v[v[p]]
        segs += [(f'{d} {tf}m fresh (touch #1)', z[z[f'{p}_fresh']]),
                 (f'{d} {tf}m retest (touch #2+)', z[~z[f'{p}_fresh']])]
    return segs


def md_table(rows, months, hits=HITS_SHORT, rw=True, n_boot=S.N_BOOT, csv_rows=None, tag=''):
    lines = [S.table_header(hits)]
    if rw:
        lines.append(S.rw_curve(hits))
    for lab, df in rows:
        s = S.seg_stats(df, months, ci_tps=(1.0, 2.0), n_boot=n_boot)
        lines.append(S.fmt_row(lab, s, hits))
        if csv_rows is not None:
            flat = {'table': tag, 'segment': lab}
            for k, val in s.items():
                if isinstance(val, tuple):
                    flat[k + '_lo'], flat[k + '_hi'] = val
                else:
                    flat[k] = val
            csv_rows.append(flat)
    return '\n'.join(lines)


def robust_cells(views, mask_fn, oos=False, focus=True):
    """E[TP1] / E[TP2] and n per direction x mode x stop."""
    out = []
    for (st, mode), v in views.items():
        f = v[(v['is_oos'] == oos) & (v['focus'] if focus else ~v['focus'])]
        m = mask_fn(f)
        for dname, d in (('L', 1), ('S', -1)):
            x = f[m & (f['dir'] == d)]
            e1 = np.nanmean(E.tp_outcome_r(x, 1.0)) if len(x) else np.nan
            e2 = np.nanmean(E.tp_outcome_r(x, 2.0)) if len(x) else np.nan
            out.append({'stop': st, 'mode': mode, 'dir': dname, 'n': len(x), 'E1': e1, 'E2': e2})
    return pd.DataFrame(out)


def robust_md(label_fns, views, oos=False):
    head = '| segment | ' + ' | '.join(f'{st[:6]} {m[:5]} {d}' for st in ('candle_b10', 'pivot')
                                       for m in ('fixed', 'trail') for d in ('L', 'S')) + ' |'
    lines = [head, '|' + '---|' * 9]
    rows = []
    for lab, fn in label_fns:
        c = robust_cells(views, fn, oos)
        c.insert(0, 'segment', lab)
        rows.append(c)
        cells = ' | '.join(f"{r.E1:+.3f} / {r.E2:+.3f} ({r.n})" for r in c.itertuples())
        lines.append(f'| {lab} | {cells} |')
    return '\n'.join(lines), pd.concat(rows, ignore_index=True)


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    views = S.load()
    csv = []
    out = []
    v = views[('candle_b10', 'fixed')]
    vis = v[~v['is_oos']]
    fis = vis[vis['focus']]

    out.append('## T1. IS, fixed / candle_b10 / fills 06:00-10:00 London\n')
    out.append(md_table(seg_list(fis), S.IS_MONTHS, HITS_FULL, csv_rows=csv, tag='T1_is_focus'))

    out.append('\n\n## T2. IS robustness: E[TP1] / E[TP2] (n), 06:00-10:00, per stop x mode x direction\n')
    fns = [('baseline', lambda x: pd.Series(True, index=x.index)),
           ('no zone touched', lambda x: ~x['zone_any']),
           ('zone_any', lambda x: x['zone_any'])]
    fns += [(f'{d} {tf}m', (lambda x, p=f'zone_{d}_{tf}': x[p])) for d, tf in KEYS]
    fns += [(f'{d} {tf}m fresh', (lambda x, p=f'zone_{d}_{tf}': x[p] & x[f'{p}_fresh'])) for d, tf in KEYS]
    fns += [(lab, fn) for lab, fn in RECOMMENDED.items()]
    md, rob = robust_md(fns, views)
    out.append(md)
    rob.to_csv(REPORTS / 'zones_robustness_is.csv', index=False)

    out.append('\n\n## T3. IS fresh vs retest, fixed / candle_b10 / 06:00-10:00\n')
    out.append(md_table(fresh_list(fis), S.IS_MONTHS, rw=False, csv_rows=csv, tag='T3_fresh'))

    out.append('\n\n## T4. IS lookback window (3m bars before the arming bar), fixed / candle_b10 / 06:00-10:00\n')
    rows = []
    for d, tf in KEYS:
        p = f'zone_{d}_{tf}'
        for L in Z.LOOKBACKS:
            col = p if L == Z.DEFAULT_LB else f'{p}_lb{L}'
            rows.append((f'{d} {tf}m, lookback {L}', fis[fis[col]]))
    for L in Z.LOOKBACKS:
        col = 'zone_any' if L == Z.DEFAULT_LB else f'zone_any_lb{L}'
        rows.append((f'zone_any, lookback {L}', fis[fis[col]]))
    out.append(md_table(rows, S.IS_MONTHS, rw=False, csv_rows=csv, tag='T4_lookback'))

    out.append('\n\n## T5. IS confluence (number of def x tf sets touched), fixed / candle_b10 / 06:00-10:00\n')
    rows = [(f'{c} sets', fis[fis['zone_confluence'] == c]) for c in range(5)]
    rows.append(('5-6 sets', fis[fis['zone_confluence'] >= 5]))
    out.append(md_table(rows, S.IS_MONTHS, rw=False, csv_rows=csv, tag='T5_confluence'))

    out.append('\n\n## T6. IS zone stop vs candle_b10 vs pivot (same trades), 06:00-10:00\n')
    zrows = []
    for mode in ('fixed', 'trail'):
        for d, tf in KEYS:
            p = f'zone_{d}_{tf}'
            b = views[('candle_b10', mode)]
            b = b[~b['is_oos'] & b['focus'] & b[p]]
            pv = views[('pivot', mode)]
            pv = pv[~pv['is_oos'] & pv['focus'] & pv[p]]
            zs = S.zone_stop_view(b, p)
            for st, df in (('candle_b10', b), ('pivot', pv), ('zone', zs)):
                s = S.seg_stats(df, S.IS_MONTHS, ci_tps=(1.0,))
                zrows.append({'mode': mode, 'zones': f'{d} {tf}m', 'stop': st, 'n': s['n'],
                              'med_risk_atr': s['med_risk_atr'], 'hit_1': s['hit_1'], 'hit_2': s['hit_2'],
                              'hit_3': s['hit_3'], 'E1': s['exp_1'], 'E1_lo': s['ci_1'][0],
                              'E1_hi': s['ci_1'][1], 'E2': s['exp_2'], 'E3': s['exp_3'],
                              'amb_fill': float(df['amb_fill'].mean())})
    zdf = pd.DataFrame(zrows)
    zdf.to_csv(REPORTS / 'zones_zone_stop_is.csv', index=False)
    lines = ['| mode | zones | stop | n | med risk (ATR) | P(≥1R)% | P(≥2R)% | P(≥3R)% | E[TP1] [95% CI] | E[TP2] | E[TP3] | amb_fill % |',
             '|' + '---|' * 12]
    for r in zdf.itertuples():
        lines.append(f'| {r.mode} | {r.zones} | {r.stop} | {r.n} | {r.med_risk_atr:.2f} | {100*r.hit_1:.1f} | '
                     f'{100*r.hit_2:.1f} | {100*r.hit_3:.1f} | {r.E1:+.3f} [{r.E1_lo:+.2f}, {r.E1_hi:+.2f}] | '
                     f'{r.E2:+.3f} | {r.E3:+.3f} | {100*r.amb_fill:.1f} |')
    out.append('\n'.join(lines))

    out.append('\n\n## T7. IS room to the nearest alive opposing zone, fixed / candle_b10 / 06:00-10:00\n')
    edges = [0, 1e-9, 1, 2, 3, 5, 10, 20.0001]
    names = ['0 (inside)', '(0,1)', '[1,2)', '[2,3)', '[3,5)', '[5,10)', '[10,20]']
    lines = ['| room column | ' + ' | '.join(names) + ' |', '|' + '---|' * (len(names) + 1)]
    room_rows = []
    for col in ['zone_room_R'] + [f'zone_{d}_{tf}_room_R' for d, tf in KEYS]:
        cells = []
        for lo, hi, nm in zip(edges[:-1], edges[1:], names):
            x = fis[(fis[col] >= lo) & (fis[col] < hi)]
            e1 = np.nanmean(E.tp_outcome_r(x, 1.0)) if len(x) else np.nan
            h2 = (x['mfe_eod'] >= 2).mean() if len(x) else np.nan
            cells.append(f'{e1:+.3f} / {100*h2:.0f}% ({len(x)})')
            room_rows.append({'col': col, 'bin': nm, 'n': len(x), 'E1': e1, 'hit_2': h2,
                              'med_maxR': float(x['mfe_eod'].median()) if len(x) else np.nan})
        lines.append(f'| {col} | ' + ' | '.join(cells) + ' |')
    out.append('cells: E[TP1] / P(max R ≥ 2) (n)\n\n' + '\n'.join(lines))
    pd.DataFrame(room_rows).to_csv(REPORTS / 'zones_room_is.csv', index=False)

    out.append('\n\n**Barrier test** (IS, fixed / candle_b10): P(max R ≥ x) when the nearest opposing zone '
               'is at least x R away ("far") vs closer than x R ("near").\n')
    lines = ['| room column | window | x=1 far / near | x=2 far / near | x=3 far / near |', '|---|---|---|---|---|']
    for col in ['zone_room_R', 'zone_ob_15_room_R', 'zone_ob_30_room_R', 'zone_pivot_15_room_R',
                'zone_pivot_30_room_R']:
        for vv, tag in ((fis, '06-10'), (vis[~vis['focus']], 'rest of day')):
            cells = []
            for x in (1, 2, 3):
                far = vv[col] >= x
                cells.append(f"{100 * (vv.loc[far, 'mfe_eod'] >= x).mean():.1f} ({far.sum()}) / "
                             f"{100 * (vv.loc[~far, 'mfe_eod'] >= x).mean():.1f} ({(~far).sum()})")
            lines.append(f'| {col} | {tag} | ' + ' | '.join(cells) + ' |')
    out.append('\n'.join(lines))

    out.append('\n\n## T8. IS rest of the day (fills outside 06:00-10:00), fixed / candle_b10\n')
    rest = vis[~vis['focus']]
    rows = seg_list(rest)[:9] + [(lab, rest[fn(rest)]) for lab, fn in RECOMMENDED.items()]
    out.append(md_table(rows, S.IS_MONTHS, csv_rows=csv, tag='T8_is_rest'))

    out.append('\n\n## T9. IS by year, recommended candidates (fixed / candle_b10 / 06:00-10:00)\n')
    rows = []
    for lab, fn in RECOMMENDED.items():
        for y in range(2020, 2025):
            fy = fis[fis['year'] == y]
            rows.append((f'{lab} {y}', fy[fn(fy)]))
            rows.append((f'  rest of trades {y}', fy[~fn(fy)]))
    out.append(md_table(rows, 12.0, rw=False, n_boot=1000, csv_rows=csv, tag='T9_is_years'))

    # ---------------- OOS: recommended configurations only ----------------
    voos = v[v['is_oos']]
    foos = voos[voos['focus']]
    out.append('\n\n## T10. OOS (2025-01-01 -> 2026-09-21), recommended only, fixed / candle_b10 / 06:00-10:00\n')
    rows = [('baseline (all trades), OOS', foos)]
    for lab, fn in RECOMMENDED.items():
        rows.append((f'{lab}, IS', fis[fn(fis)]))
        rows.append((f'{lab}, OOS', foos[fn(foos)]))
        rows.append((f'  rest of trades, OOS', foos[~fn(foos)]))
    lines = [S.table_header(HITS_FULL), S.rw_curve(HITS_FULL)]
    for lab, df in rows:
        months = S.IS_MONTHS if lab.endswith(', IS') else S.OOS_MONTHS
        s = S.seg_stats(df, months, ci_tps=(1.0, 2.0))
        lines.append(S.fmt_row(lab, s, HITS_FULL))
        flat = {'table': 'T10_oos', 'segment': lab}
        for k, val in s.items():
            if isinstance(val, tuple):
                flat[k + '_lo'], flat[k + '_hi'] = val
            else:
                flat[k] = val
        csv.append(flat)
    out.append('\n'.join(lines))

    out.append('\n\n## T11. OOS robustness: E[TP1] / E[TP2] (n), 06:00-10:00\n')
    md, rob_oos = robust_md([('baseline', lambda x: pd.Series(True, index=x.index))]
                            + list(RECOMMENDED.items()), views, oos=True)
    out.append(md)
    rob_oos.to_csv(REPORTS / 'zones_robustness_oos.csv', index=False)

    out.append('\n\n## T12. OOS by year, recommended (fixed / candle_b10 / 06:00-10:00)\n')
    for y, months in ((2025, 12.0), (2026, S.OOS_MONTHS - 12.0)):
        fy = foos[foos['year'] == y]
        rows = []
        for lab, fn in RECOMMENDED.items():
            rows.append((f'{lab} {y}', fy[fn(fy)]))
            rows.append((f'  rest of trades {y}', fy[~fn(fy)]))
        out.append(md_table(rows, months, rw=False, n_boot=1000, csv_rows=csv, tag=f'T12_oos_{y}') + '\n')

    pd.DataFrame(csv).to_csv(REPORTS / 'zones_segments.csv', index=False)
    text = '\n'.join(out)
    (Z.HERE / 'tables.md').write_text(text, encoding='utf-8')
    print(text)


if __name__ == '__main__':
    main()
