"""
Sanity checks for the stops agent:
  1. my stop constructors + simulation wrapper reproduce the universe's built-in stop outcomes
     exactly (stop prices, risk and every engine.OUTCOME_COLS column);
  2. common.amb_treatment('mid'/'opt') equals agents/timing/evalkit.amb_variant (read-only import);
  3. leg_run reproduces the verifier's example (3m10-fixed-L-1672761600: leg 1830.875, run low 1827.525).
  python agents/stops/check_builtin.py
"""
import sys
import time

import numpy as np

import common as C

E = C.E


def check_builtins(ctx):
    reg = C.variant_registry()
    rules = {k: reg[k][1] for k in C.BUILTIN_EQUIV}
    res = C.run_variants(ctx, rules, keep=tuple(E.OUTCOME_COLS))
    oc = ctx.outcomes.set_index(['stop_type', 'trade_id'])
    ids = ctx.trades['trade_id'].to_numpy()
    bad = 0
    for j, (mine, theirs) in enumerate(C.BUILTIN_EQUIV.items()):
        ref = oc.loc[theirs].reindex(ids)
        worst = {}
        for col in ['stop_px', 'risk'] + list(E.OUTCOME_COLS):
            a = res[col][j].astype(np.float64)
            b = ref[col].to_numpy(np.float64)
            same_nan = np.array_equal(np.isnan(a), np.isnan(b))
            diff = np.nanmax(np.abs(a - b)) if np.isfinite(a).any() else 0.0
            if not same_nan or diff > 1e-4:
                worst[col] = (same_nan, diff)
        print(f'{mine:12s} vs {theirs:10s}: ' + ('identical' if not worst else f'DIFFERENT {worst}'))
        bad += bool(worst)
    return bad


def check_mid(ctx):
    sys.path.insert(0, str(C.ROOT / 'agents' / 'timing'))
    import evalkit  # noqa: E402  (read-only use of the timing agent's helper)
    fb = C.fill_bar_trade_space(ctx)
    bad = 0
    for st in ('candle', 'candle_b10', 'pivot'):
        df = E.view(ctx.trades, ctx.outcomes, st, mode=None)
        assert (df['trade_id'].to_numpy() == ctx.trades['trade_id'].to_numpy()).all()
        df = evalkit.add_fill_bar(df, ctx.m1)
        for variant in ('mid', 'opt'):
            ref = evalkit.amb_variant(df, variant)
            keep, mfe = C.amb_treatment(variant, df['amb_fill'].to_numpy(), fb, df['risk'].to_numpy(),
                                        df['mfe_eod'].to_numpy())
            same_ids = np.array_equal(df['trade_id'].to_numpy()[keep], ref['trade_id'].to_numpy())
            same_mfe = same_ids and np.allclose(mfe[keep], ref['mfe_eod'].to_numpy(np.float64), atol=1e-5)
            print(f'amb_treatment {variant:3s} {st:10s} == evalkit: {same_ids and same_mfe} '
                  f'(kept {keep.sum():,} of {len(keep):,})')
            bad += not (same_ids and same_mfe)
        # whole-table version used by exits.py: every mfe_<h> and t_<x>R column
        ref = evalkit.amb_variant(df, 'mid')
        keep, _, tab = C.amb_mid_table(df[['trade_id', 'risk', 'amb_fill'] + [c for c in E.OUTCOME_COLS
                                                                               if c.startswith(('mfe_', 't_'))]], fb)
        tab = tab[keep]
        cols = ['mfe_' + h for h in E.HORIZON_KEYS] + ['t_%gR' % x for x in E.R_TARGETS]
        same = np.array_equal(tab['trade_id'].to_numpy(), ref['trade_id'].to_numpy()) and all(
            np.allclose(tab[c].to_numpy(np.float64), ref[c].to_numpy(np.float64), atol=1e-5, equal_nan=True)
            for c in cols)
        print(f'amb_mid_table     {st:10s} == evalkit (all mfe_*/t_*R): {same}')
        bad += not same
    return bad


def check_leg_run(ctx):
    tid = '3m10-fixed-L-1672761600'
    i = int(np.flatnonzero(ctx.trades['trade_id'].to_numpy() == tid)[0])
    s = C.Side(ctx, 1, np.array([i]))
    leg, run = float(s.leg_low()[0]), float(s.leg_run_low()[0])
    ok = abs(leg - 1830.875) < 1e-6 and abs(run - 1827.525) < 1e-6
    print(f'{tid}: leg {leg:.3f}, leg_run {run:.3f} -> {"as the verifier found" if ok else "MISMATCH"}')
    return not ok


def main():
    t0 = time.time()
    ctx = C.Ctx()
    bad = check_builtins(ctx) + check_mid(ctx) + check_leg_run(ctx)
    print(f'{"ALL CHECKS PASSED" if bad == 0 else f"{bad} CHECK(S) FAILED"} ({time.time() - t0:.0f}s)')


if __name__ == '__main__':
    main()
