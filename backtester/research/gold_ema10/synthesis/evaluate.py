"""
Evaluation helpers for the synthesis step: join every agent's feature table onto the universe and
score filtered subsets the same way (hit-rate curve vs random walk, expectancy by TP, session
bootstrap CIs, IS vs OOS).
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import engine as E  # noqa: E402

FEATURE_DIR = E.ROOT / 'features'
HIT_XS = (0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0)
TPS = (1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0)
WINDOW = (360, 600)          # fills 06:00-10:00 London


def load_features(names=('levels', 'zones', 'trend', 'timing', 'stops')) -> pd.DataFrame:
    """All available agent feature tables joined on trade_id (missing ones are skipped)."""
    frames = []
    for n in names:
        p = FEATURE_DIR / f'{n}.pkl'
        if p.exists():
            f = pd.read_pickle(p)
            if f.index.name != 'trade_id' and 'trade_id' in f.columns:
                f = f.set_index('trade_id')
            frames.append(f)
    return pd.concat(frames, axis=1) if frames else pd.DataFrame()


def load_stop_outcomes(name: str) -> pd.DataFrame:
    """Extra stop variants saved by the stops agent in engine outcomes format."""
    return pd.read_pickle(FEATURE_DIR / f'stops_outcomes_{name}.pkl')


def frame(stop_type: str = 'candle_b10', mode: str | None = 'fixed', window=WINDOW,
          features: pd.DataFrame | None = None) -> pd.DataFrame:
    """Universe trades for one stop type (built-in or a stops-agent variant) joined with features."""
    trades, outcomes = E.load_universe(3, 10)
    if stop_type in E.STOP_TYPES:
        df = E.view(trades, outcomes, stop_type, mode)
    else:
        oc = load_stop_outcomes(stop_type).drop(columns='stop_type')
        t = trades if mode is None else trades[trades['mode'] == mode]
        df = t.merge(oc, on='trade_id', how='inner')
    if window is not None:
        df = df[(df['lon_min'] >= window[0]) & (df['lon_min'] < window[1])]
    df = df[np.isfinite(df['risk'])]
    if features is not None and len(features):
        df = df.join(features, on='trade_id')
    return df.reset_index(drop=True)


def rw_curve(xs=HIT_XS) -> np.ndarray:
    """Random-walk benchmark: P(reach +x before -1) = 1/(1+x)."""
    return 1.0 / (1.0 + np.asarray(xs))


def hit_curve(df: pd.DataFrame, horizon: str = 'eod', xs=HIT_XS) -> np.ndarray:
    m = df['mfe_' + horizon].to_numpy()
    return np.array([np.mean(m >= x) for x in xs]) if len(m) else np.full(len(xs), np.nan)


def exp_curve(df: pd.DataFrame, horizon: str = 'eod', tps=TPS) -> np.ndarray:
    return np.array([np.nanmean(E.tp_outcome_r(df, tp, horizon)) if len(df) else np.nan for tp in tps])


def edge_score(df: pd.DataFrame, horizon: str = 'eod') -> float:
    """Mean lift of the hit-rate curve over the random walk at 1, 1.5, 2 and 3R (percentage points)."""
    xs = (1.0, 1.5, 2.0, 3.0)
    return float(np.mean(hit_curve(df, horizon, xs) - rw_curve(xs)) * 100)


def session_bootstrap(df: pd.DataFrame, tp: float, horizon: str = 'eod', n_boot: int = 1000,
                      seed: int = 0) -> tuple[float, float]:
    """95% CI of the mean R at a fixed TP, resampling whole sessions (same-day trades correlate)."""
    if len(df) == 0:
        return (np.nan, np.nan)
    r = E.tp_outcome_r(df, tp, horizon)
    g = pd.DataFrame({'s': df['sess_ny'].to_numpy(), 'r': r}).groupby('s')['r'].agg(['sum', 'count'])
    sums, counts = g['sum'].to_numpy(), g['count'].to_numpy()
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(sums), size=(n_boot, len(sums)))
    means = sums[idx].sum(axis=1) / counts[idx].sum(axis=1)
    return float(np.percentile(means, 2.5)), float(np.percentile(means, 97.5))


def evaluate(df: pd.DataFrame, horizon: str = 'eod', label: str = '') -> dict:
    """One row of headline stats for a subset (use on IS and OOS separately)."""
    n = len(df)
    row = {'label': label, 'n': n}
    if n == 0:
        return row
    months = max((df['fill_ts'].max() - df['fill_ts'].min()) / (86400 * 30.44), 1.0)
    row['per_month'] = n / months
    row['sessions'] = df['sess_ny'].nunique()
    hc = hit_curve(df, horizon)
    for x, v in zip(HIT_XS, hc):
        row[f'hit_{x:g}R'] = v
    ec = exp_curve(df, horizon)
    for tp, v in zip(TPS, ec):
        row[f'exp_{tp:g}R'] = v
    best = int(np.nanargmax(ec))
    row['best_tp'] = TPS[best]
    row['best_exp'] = ec[best]
    row['edge_pp'] = edge_score(df, horizon)
    row['median_maxR'] = float(np.nanmedian(df['mfe_' + horizon]))
    row['median_tmax'] = float(np.nanmedian(df['t_max']))
    return row


def evaluate_is_oos(df: pd.DataFrame, horizon: str = 'eod', label: str = '', tp: float | None = None,
                    ci: bool = True) -> dict:
    """IS stats, plus OOS stats at the TP chosen on IS (no peeking)."""
    ins, oos = df[~df['is_oos']], df[df['is_oos']]
    a = evaluate(ins, horizon, label)
    tp = tp if tp is not None else a.get('best_tp', 2.0)
    out = {'label': label, 'tp': tp, 'n_is': a['n'], 'n_oos': len(oos),
           'per_month_is': a.get('per_month', np.nan),
           'exp_is': float(np.nanmean(E.tp_outcome_r(ins, tp, horizon))) if len(ins) else np.nan,
           'exp_oos': float(np.nanmean(E.tp_outcome_r(oos, tp, horizon))) if len(oos) else np.nan,
           'edge_is': a.get('edge_pp', np.nan),
           'edge_oos': edge_score(oos, horizon) if len(oos) else np.nan,
           'hit_tp_is': float(np.mean(ins['mfe_' + horizon] >= tp)) if len(ins) else np.nan,
           'hit_tp_oos': float(np.mean(oos['mfe_' + horizon] >= tp)) if len(oos) else np.nan}
    if ci:
        out['ci_is'] = session_bootstrap(ins, tp, horizon)
        out['ci_oos'] = session_bootstrap(oos, tp, horizon)
    return out
