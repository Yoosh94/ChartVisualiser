"""
Regenerate the stops agent's outcome tables (exact engine outcomes format: trade_id, stop_type,
stop_px, risk, risk_atr + engine.OUTCOME_COLS; one row per trade of output/universe_3m_ema10.pkl,
in universe row order; stop_px real price, risk in $ = |fill - stop|, risk_atr = risk / atr_sig).

  python agents/stops/build_outcomes.py

Recommended stop = built-in `candle_b10` (signal candle low/high -/+ 0.10 x ATR14): its engine
outcomes are already in the universe. Runner-up = `candle_b05` (same with 0.05 x ATR14).

features/stops_outcomes_candle_b05.pkl        runner-up, engine rules (conservative intrabar)
features/stops_outcomes_candle_b05_path.pkl   runner-up, 1m path heuristic (see below)
features/stops_outcomes_candle_b10_path.pkl   recommended stop, 1m path heuristic
features/stops_outcomes_pivot_path.pkl        built-in pivot, 1m path heuristic (same trade set)

*_path files: the fill bar and the stop bar are re-scored with the path heuristic (bullish 1m bar
O->L->H->C, else O->H->L->C; it picks the right order for 88-91% of 2-5m bars checked against
their 1m sub-bars, see path_check.py). This is an exact re-simulation; the study-wide 'mid'
treatment (agents/timing/evalkit.amb_variant) is its approximation on the engine outcomes. Fills
the heuristic says could not have happened (fixed mode only - the only mode that cancels on a trade
through the signal candle's low/high: the fill bar traded through it before crossing the entry)
have NaN in every outcome column -> drop NaN mfe_eod rows before engine.summarize (which counts NaN
as a miss). In these files amb_fill means "stopped inside the fill bar after the re-scoring".
Everything is recomputed from output/universe_3m_ema10.pkl and the 1m data, so rerun this after
any universe rebuild.
"""
import time

import numpy as np
import pandas as pd

import common as C

E = C.E
ENGINE_STOPS = {'candle_b05': 'c005'}
PATH_STOPS = {'candle_b05_path': 'c005', 'candle_b10_path': 'c010', 'pivot_path': 'piv_k2_lb40'}


def path_outcomes(ctx: C.Ctx, rule, name: str, chunk: int = 6000) -> pd.DataFrame:
    """Outcomes for one stop rule under the fill-bar + stop-bar path heuristic, engine format."""
    tr = ctx.trades
    mode = tr['mode'].to_numpy()
    parts = []
    for d in (1, -1):
        s, st = C.mirrored_stops(ctx, {name: rule}, d)
        p = C.fill_bar_paths(s, mode[s.pos])
        l0 = np.where(p['low_first'], p['post_low'], np.nan)
        hf0 = p['high_first'] | p['low_first']
        out = np.concatenate([
            C.simulate_outcomes_path(s.mm, s.fill_k[a:a + chunk], s.E[a:a + chunk], st[a:a + chunk],
                                     l0[a:a + chunk], hf0[a:a + chunk], stop_bar=True)
            for a in range(0, len(s.pos), chunk)])[:, 0, :]
        out[p['cancel']] = np.nan
        oc = pd.DataFrame(out, columns=E.OUTCOME_COLS)
        oc.insert(0, 'trade_id', tr['trade_id'].to_numpy()[s.pos])
        oc.insert(1, 'stop_type', name)
        oc.insert(2, 'stop_px', d * st[:, 0])
        oc.insert(3, 'risk', s.E - st[:, 0])
        oc.insert(4, 'risk_atr', oc['risk'].to_numpy() / s.a)
        oc['_pos'] = s.pos
        parts.append(oc)
    oc = pd.concat(parts, ignore_index=True).sort_values('_pos').drop(columns='_pos')
    oc['stop_type'] = oc['stop_type'].astype('category')
    return oc.reset_index(drop=True)


def main():
    t0 = time.time()
    ctx = C.Ctx(with_outcomes=False)
    reg = C.variant_registry()
    C.FEATURES.mkdir(parents=True, exist_ok=True)
    jobs = [(n, k, C.full_outcomes) for n, k in ENGINE_STOPS.items()] + \
           [(n, k, path_outcomes) for n, k in PATH_STOPS.items()]
    for name, key, fn in jobs:
        oc = fn(ctx, reg[key][1], name)
        assert list(oc.columns) == ['trade_id', 'stop_type', 'stop_px', 'risk', 'risk_atr'] + list(E.OUTCOME_COLS)
        assert (oc['trade_id'].to_numpy() == ctx.trades['trade_id'].to_numpy()).all()
        path = C.FEATURES / f'stops_outcomes_{name}.pkl'
        oc.to_pickle(path)
        print(f'{path.name}: {len(oc):,} rows, {int(oc["mfe_eod"].isna().sum()):,} NaN rows '
              f'({time.time() - t0:.0f}s)', flush=True)


if __name__ == '__main__':
    main()
