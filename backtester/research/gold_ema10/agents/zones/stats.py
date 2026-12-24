"""
Segment statistics for the zones agent, per SPEC's evaluation protocol: n, trades/month, hit-rate
curve P(mfe_eod >= x), expectancy for fixed TPs at eod (gross), median max R, median t_max and
95% CIs for the expectancy from a bootstrap by session (sess_ny).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import zonelib as Z

E = Z.E
X_HIT = (0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0)
TPS = (1.0, 1.5, 2.0, 3.0)
FOCUS = (360, 600)                          # fills 06:00-10:00 London
IS_MONTHS = 60.0                            # 2020-01 .. 2024-12
OOS_MONTHS = (pd.Timestamp('2026-09-21') - pd.Timestamp('2025-01-01')).days / 30.4375
N_BOOT = 2000


def load(stop_types=('candle_b10', 'pivot'), modes=('fixed', 'trail')) -> dict:
    """{(stop_type, mode): universe view joined with the zones feature table}."""
    trades, outcomes = E.load_universe(3, 10)
    feat = pd.read_pickle(Z.ROOT / 'features' / 'zones.pkl')
    trades = trades.join(feat, on='trade_id')
    trades['focus'] = trades['lon_min'].between(FOCUS[0], FOCUS[1] - 1)
    return {(s, m): E.view(trades, outcomes, s, m) for s in stop_types for m in modes}


def zone_stop_view(base: pd.DataFrame, stop_type: str) -> pd.DataFrame:
    """Same trades as `base` (a view), outcome columns replaced by a zone stop's outcomes."""
    oc = pd.read_pickle(Z.HERE / 'zone_stop_outcomes.pkl')
    oc = oc[oc['stop_type'] == stop_type].drop(columns='stop_type')
    keep = [c for c in base.columns if c not in oc.columns or c == 'trade_id']
    return base[keep].merge(oc, on='trade_id', how='inner')


def boot_ci(r: np.ndarray, sess: np.ndarray, n_boot: int = N_BOOT, seed: int = 0) -> tuple[float, float]:
    """95% CI of mean(r), resampling whole sessions with replacement."""
    ok = np.isfinite(r)
    r, sess = r[ok], sess[ok]
    if len(r) < 2:
        return (np.nan, np.nan)
    codes, uniq = pd.factorize(sess)
    S = len(uniq)
    sums = np.bincount(codes, weights=r, minlength=S)
    cnts = np.bincount(codes, minlength=S).astype(float)
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, S, size=(n_boot, S))
    m = sums[idx].sum(axis=1) / cnts[idx].sum(axis=1)
    lo, hi = np.percentile(m, [2.5, 97.5])
    return float(lo), float(hi)


def seg_stats(df: pd.DataFrame, months: float, ci_tps=(1.0, 2.0), n_boot: int = N_BOOT) -> dict:
    n = len(df)
    out = {'n': n, 'per_month': n / months}
    if n == 0:
        return out
    mfe = df['mfe_eod'].to_numpy()
    for x in X_HIT:
        out[f'hit_{x:g}'] = float(np.mean(mfe >= x))
    sess = df['sess_ny'].to_numpy()
    for tp in TPS:
        r = E.tp_outcome_r(df, tp, 'eod', 0.0)
        out[f'exp_{tp:g}'] = float(np.nanmean(r))
        if tp in ci_tps:
            out[f'ci_{tp:g}'] = boot_ci(r, sess, n_boot) if n >= 30 else (np.nan, np.nan)
    out['med_maxR'] = float(np.nanmedian(mfe))
    out['med_tmax'] = float(np.nanmedian(df['t_max'].to_numpy()))
    out['med_risk_atr'] = float(np.nanmedian(df['risk_atr'].to_numpy()))
    return out


def fmt_row(label: str, s: dict, hits=(0.5, 1, 2, 3, 5), tps=(1.0, 1.5, 2.0, 3.0)) -> str:
    if s['n'] == 0:
        return f'| {label} | 0 |' + ' |' * (len(hits) + len(tps) + 5)
    h = ' | '.join(f"{100 * s[f'hit_{x:g}']:.1f}" for x in hits)
    e = ' | '.join(f"{s[f'exp_{tp:g}']:+.3f}" for tp in tps)
    c1 = s.get('ci_1', (np.nan, np.nan))
    c2 = s.get('ci_2', (np.nan, np.nan))
    return (f"| {label} | {s['n']} | {s['per_month']:.1f} | {h} | {e} | "
            f"[{c1[0]:+.2f}, {c1[1]:+.2f}] | [{c2[0]:+.2f}, {c2[1]:+.2f}] | "
            f"{s['med_maxR']:.2f} | {s['med_tmax']:.0f} |")


def table_header(hits=(0.5, 1, 2, 3, 5), tps=(1.0, 1.5, 2.0, 3.0)) -> str:
    cols = (['segment', 'n', '/mo'] + [f'P(≥{x:g}R)%' for x in hits] + [f'E[TP{tp:g}]' for tp in tps]
            + ['95% CI E[TP1]', '95% CI E[TP2]', 'med maxR', 'med t_max'])
    return '| ' + ' | '.join(cols) + ' |\n|' + '---|' * len(cols)


def rw_curve(hits=(0.5, 1, 2, 3, 5)) -> str:
    """The random-walk benchmark P(max R >= x) = 1/(1+x), as a table row."""
    h = ' | '.join(f'{100 / (1 + x):.1f}' for x in hits)
    return f'| random walk 1/(1+x) | | | {h} | 0 | 0 | 0 | 0 | | | | |'
