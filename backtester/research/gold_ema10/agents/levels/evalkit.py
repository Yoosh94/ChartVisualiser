"""
Evaluation helpers for the levels analysis: joined views, segment statistics per SPEC.md's protocol
(hit-rate curve, expectancy per TP at eod, median max R / t_max, session-bootstrap CIs), and the
difference of a segment against its complement on the same bootstrap draws.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import levels_lib as LL

E = LL.E
XS = (0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0)
TPS = (1.0, 1.5, 2.0, 3.0)
FOCUS = (360, 600)
IS_MONTHS = 60.0                                   # 2020-01 .. 2024-12
OOS_MONTHS = (pd.Timestamp('2026-09-21') - pd.Timestamp('2025-01-01')).days / 30.44


def rw(x):
    return 1.0 / (1.0 + x)


class Views:
    """trades x outcomes x level features, one frame per (stop_type, mode), cached."""

    def __init__(self, extra: pd.DataFrame | None = None):
        self.trades, self.outcomes = E.load_universe(3, 10)
        self.feat = pd.read_pickle(LL.ROOT / 'features' / 'levels.pkl')
        if extra is not None:
            self.feat = self.feat.join(extra)
        self._cache = {}

    def get(self, stop_type='candle_b10', mode='fixed') -> pd.DataFrame:
        key = (stop_type, mode)
        if key not in self._cache:
            v = E.view(self.trades, self.outcomes, stop_type, mode)
            v = v.join(self.feat, on='trade_id')
            v['r_tp'] = np.nan
            self._cache[key] = v.reset_index(drop=True)
        return self._cache[key]


def focus(df, lo=FOCUS[0], hi=FOCUS[1]):
    m = (df['lon_min'] >= lo) & (df['lon_min'] < hi)
    return df[m]


class Boot:
    """Session bootstrap weights for one base frame (multinomial resampling of sessions)."""

    def __init__(self, df: pd.DataFrame, B: int = 2000, seed: int = 1):
        sess = df['sess_ny'].to_numpy()
        u, inv = np.unique(sess, return_inverse=True)
        self.inv = inv
        self.S = len(u)
        rng = np.random.default_rng(seed)
        self.W = rng.multinomial(self.S, np.full(self.S, 1.0 / self.S), size=B).astype(np.float32)

    def means(self, vals: np.ndarray, mask: np.ndarray) -> np.ndarray:
        """Bootstrap distribution of the mean of vals[mask] (nan-safe)."""
        ok = mask & np.isfinite(vals)
        s = np.bincount(self.inv[ok], weights=vals[ok], minlength=self.S).astype(np.float32)
        c = np.bincount(self.inv[ok], minlength=self.S).astype(np.float32)
        with np.errstate(invalid='ignore', divide='ignore'):
            return (self.W @ s) / (self.W @ c)


def tp_r(df: pd.DataFrame, tp: float) -> np.ndarray:
    return E.tp_outcome_r(df, tp, 'eod', 0.0)


def seg_stats(df: pd.DataFrame, mask: np.ndarray | None = None, boot: Boot | None = None,
              ci_tps=(1.0, 2.0), vs_rest: bool = False, months: float | None = None,
              rest: np.ndarray | None = None) -> dict:
    """SPEC metrics for df[mask]. With boot (built on df) adds 95% CIs; vs_rest adds the CI of
    (segment - comparison group) on the same draws. The comparison group is `rest` if given
    (e.g. the complement within one direction), else every other trade (~mask)."""
    if mask is None:
        mask = np.ones(len(df), bool)
    mask = np.asarray(mask, bool)
    rest = ~mask if rest is None else np.asarray(rest, bool)
    sub = df[mask]
    n = int(mask.sum())
    out = {'n': n}
    if months:
        out['per_month'] = n / months
    if n == 0:
        return out
    mfe = sub['mfe_eod'].to_numpy()
    for x in XS:
        out[f'p{x:g}'] = float(np.mean(mfe >= x))
    for tp in TPS:
        out[f'e{tp:g}'] = float(np.nanmean(tp_r(sub, tp)))
    out['med_maxR'] = float(np.nanmedian(mfe))
    out['med_tmax'] = float(np.nanmedian(sub['t_max']))
    out['sessions'] = int(sub['sess_ny'].nunique())
    if boot is not None:
        for tp in ci_tps:
            r = tp_r(df, tp)
            bm = boot.means(r, mask)
            out[f'e{tp:g}_lo'], out[f'e{tp:g}_hi'] = (float(v) for v in np.nanpercentile(bm, [2.5, 97.5]))
            if vs_rest:
                br = boot.means(r, rest)
                dd = bm - br
                out[f'd{tp:g}'] = float(np.nanmean(r[mask]) - np.nanmean(r[rest]))
                out[f'd{tp:g}_lo'], out[f'd{tp:g}_hi'] = (float(v) for v in np.nanpercentile(dd, [2.5, 97.5]))
    return out


def fmt_table(rows: list[dict], cols: list[str], floatfmt: str = '{:.3f}') -> str:
    """Markdown table from a list of dicts."""
    head = '| ' + ' | '.join(cols) + ' |'
    sep = '|' + '|'.join('---' for _ in cols) + '|'
    lines = [head, sep]
    for r in rows:
        cells = []
        for c in cols:
            v = r.get(c, '')
            if isinstance(v, (float, np.floating)):
                cells.append('' if not np.isfinite(v) else floatfmt.format(v))
            else:
                cells.append(str(v))
        lines.append('| ' + ' | '.join(cells) + ' |')
    return '\n'.join(lines)
