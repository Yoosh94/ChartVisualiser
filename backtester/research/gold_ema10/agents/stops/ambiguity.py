"""
Step 4: intrabar ambiguity. Re-score trades under the 1m path heuristic (bullish bar O->L->H->C,
otherwise O->H->L->C) and compare with the engine's conservative rule.

  engine    : as the universe (fill bar touching the stop = full loss, max-R 0)
  mid / opt : the study-wide treatments of agents/timing/evalkit.amb_variant on the engine outcomes
              (mid: up-close ambiguous fill bar -> trade removed, else its max-R = the bar's high;
              opt: every ambiguous fill removed)
  heur_fill : exact re-simulation of the fill bar with the path heuristic; in fixed mode, fills whose
              bar dipped to the signal candle's low *before* crossing the entry are dropped (order
              cancelled) for every stop [hf_*]; in trail/next the low-first ambiguous fills survive
              the dip and are simulated onwards; hfall_* keeps the fixed-mode cancels as fills that
              survived the dip (a trader who could not cancel within that minute)
  heur_both : heur_fill + the stop bar's high counts when that bar is bearish and opened above the stop

  python agents/stops/ambiguity.py
Writes reports/stops_ambiguity.csv (IS, 06:00-10:00, per mode x stop) and prints a summary.
"""
import numpy as np
import pandas as pd

import common as C

E = C.E
STOPS = ['c000', 'c005', 'c010', 'c015', 'c025', 'c035', 'c050', 'c100', 'nb2', 'nb2_b10', 'nb3',
         'ema_b000', 'ema_b010', 'emac_b000', 'atr050', 'atr075', 'atr100', 'atr125', 'atr150', 'atr200',
         'flr075_c000', 'flr100_c000', 'piv_k2_lb40', 'leg', 'cap200_piv']
COLS = {c: E.OUTCOME_COLS.index(c) for c in E.OUTCOME_COLS}


def check_port(ctx, rules):
    """The ported simulator without hooks must equal engine.simulate_outcomes."""
    s = C.Side(ctx, -1)
    rng = np.random.default_rng(3)
    idx = np.sort(rng.choice(len(s.pos), 3000, replace=False))
    st = np.column_stack([r(s) for r in rules.values()])[idx]
    a = E.simulate_outcomes(s.mm, s.fill_k[idx], s.E[idx], st)
    b = C.simulate_outcomes_path(s.mm, s.fill_k[idx], s.E[idx], st)
    same = np.array_equal(np.isnan(a), np.isnan(b)) and np.nanmax(np.abs(a - b)) < 1e-6
    print('ported simulator == engine (3000 shorts x %d stops): %s' % (st.shape[1], same))
    assert same


def run(ctx, rules):
    """Per-trade outcomes (N, S, cols) for the three treatments + path classification."""
    tr = ctx.trades
    N, S = len(tr), len(rules)
    res = {k: np.full((N, S, len(E.OUTCOME_COLS)), np.nan, dtype=np.float32) for k in
           ('engine', 'heur_fill', 'heur_both')}
    res['risk'] = np.full((N, S), np.nan)
    info = {k: np.zeros(N, dtype=bool) for k in ('low_first', 'cancel', 'high_first')}
    mode = tr['mode'].to_numpy()
    for d in (1, -1):
        s, st = C.mirrored_stops(ctx, rules, d)
        res['risk'][s.pos] = s.E[:, None] - st
        p = C.fill_bar_paths(s, mode[s.pos])
        for k in info:
            info[k][s.pos] = p[k]
        l0 = np.where(p['low_first'], p['post_low'], np.nan)
        hf0 = p['high_first'] | p['low_first']
        for a in range(0, len(s.pos), 6000):
            z = slice(a, a + 6000)
            pz = s.pos[z]
            res['engine'][pz] = E.simulate_outcomes(s.mm, s.fill_k[z], s.E[z], st[z])
            res['heur_fill'][pz] = C.simulate_outcomes_path(s.mm, s.fill_k[z], s.E[z], st[z], l0[z], hf0[z])
            res['heur_both'][pz] = C.simulate_outcomes_path(s.mm, s.fill_k[z], s.E[z], st[z], l0[z], hf0[z],
                                                            stop_bar=True)
    return res, info


def main():
    ctx = C.Ctx(with_outcomes=False)
    reg = C.variant_registry()
    rules = {k: reg[k][1] for k in STOPS}
    check_port(ctx, rules)
    res, info = run(ctx, rules)
    C.CACHE.mkdir(parents=True, exist_ok=True)
    np.savez(C.CACHE / 'ambiguity_info.npz', **info)

    tr = ctx.trades
    fb = C.fill_bar_trade_space(ctx)
    sess = tr['sess_ny'].to_numpy()
    lm = tr['lon_min'].to_numpy()
    base = (~tr['is_oos'].to_numpy()) & (lm >= C.FOCUS[0]) & (lm < C.FOCUS[1])
    mode = tr['mode'].to_numpy()
    im, ir, ia = COLS['mfe_eod'], COLS['rclose_eod'], COLS['amb_fill']
    rows = []
    for md in E.MODES:
        m_all = base & (mode == md)
        m_keep = m_all & ~info['cancel']
        pos = np.flatnonzero(m_all)
        for j, name in enumerate(STOPS):
            row = {'mode': md, 'stop': name, 'n_all': int(m_all.sum()), 'n_cancel': int((m_all & info['cancel']).sum())}
            eng = res['engine'][:, j, :]
            amb = eng[:, ia] == 1
            row['amb_eng'] = float(amb[m_all].mean())
            a = m_all & amb
            row['amb_low_first'] = float((info['low_first'] & ~info['cancel'])[a].mean()) if a.any() else np.nan
            row['amb_cancel'] = float(info['cancel'][a].mean()) if a.any() else np.nan
            row['amb_high_first'] = float(info['high_first'][a].mean()) if a.any() else np.nan
            for t in ('mid', 'opt'):
                keep, mfe = C.amb_treatment(t, eng[pos, ia], fb, res['risk'][pos, j], eng[pos, im], rows=pos)
                row[f'{t}_n'] = int(keep.sum())
                row[f'{t}_score'] = C.seg_stats(mfe[keep], eng[pos, ir][keep], sess[pos][keep], boot=False)['score']
            for tag, arr, msk in (('eng_all', eng, m_all), ('eng', eng, m_keep),
                                  ('hf', res['heur_fill'][:, j, :], m_keep), ('hb', res['heur_both'][:, j, :], m_keep),
                                  ('hfall', res['heur_fill'][:, j, :], m_all)):
                st_ = C.seg_stats(arr[msk, im], arr[msk, ir], sess[msk], boot=False)
                for key in ('score', 'e1', 'e2', 'e3', 'p1', 'p2', 'p3'):
                    row[f'{tag}_{key}'] = st_[key]
                if tag in ('hf', 'hb'):
                    row[f'{tag}_stopped_bar0'] = float(np.mean(arr[msk, COLS['t_stop']] == 0))
            # paired CI of the re-scoring effect on the ranking score (same trades)
            sc_e = np.mean([C.tp_r(eng[m_keep, im], eng[m_keep, ir], tp) for tp in C.RANK_TPS], axis=0)
            hf = res['heur_fill'][:, j, :]
            sc_h = np.mean([C.tp_r(hf[m_keep, im], hf[m_keep, ir], tp) for tp in C.RANK_TPS], axis=0)
            mdiff, lo, hi = C.ci(sc_h - sc_e, sess[m_keep])
            row['d_hf_eng'], row['d_hf_lo'], row['d_hf_hi'] = float(mdiff[0]), float(lo[0]), float(hi[0])
            rows.append(row)
    df = pd.DataFrame(rows)
    out = C.REPORTS / 'stops_ambiguity.csv'
    df.to_csv(out, index=False, float_format='%.4f')
    print('wrote', out)
    pd.set_option('display.width', 250)
    pd.set_option('display.max_rows', 200)
    show = ['mode', 'stop', 'n_all', 'n_cancel', 'amb_eng', 'amb_low_first', 'amb_cancel', 'amb_high_first',
            'eng_all_score', 'mid_score', 'opt_score', 'eng_score', 'hb_score', 'hfall_score', 'd_hf_eng',
            'd_hf_lo', 'd_hf_hi']
    print(df[show].round(3).to_string(index=False))


if __name__ == '__main__':
    main()
