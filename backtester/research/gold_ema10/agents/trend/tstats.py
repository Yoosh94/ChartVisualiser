"""
Segment statistics for the trend agent: hit-rate curve, TP expectancy, medians and a session-
clustered bootstrap. Groups evaluated together share the bootstrap's session weights, so the CI of
a difference between two groups (e.g. with-trend minus baseline) accounts for them sharing days.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
import engine as E  # noqa: E402

TPS = (1.0, 1.5, 2.0, 3.0)
XS = (0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0)
FOCUS = (360, 600)                    # fills 06:00-10:00 London
IS_MONTHS = 60.0                      # 2020-01 .. 2024-12
OOS_MONTHS = (pd.Timestamp('2026-09-21') - pd.Timestamp('2025-01-01')).days / 30.4375
N_BOOT = 2000
MIN_N = 100


def tp_matrix(df: pd.DataFrame) -> np.ndarray:
    """(n, len(TPS)) per-trade R for each fixed TP, exit at end of session otherwise, gross."""
    return np.column_stack([E.tp_outcome_r(df, tp, 'eod', 0.0) for tp in TPS])


class Boot:
    """Session-clustered bootstrap weights for one frame of trades (rows of df).
    `values` (n, k) are the per-trade quantities whose means are bootstrapped; default = TP R."""

    def __init__(self, df: pd.DataFrame, n_boot: int = N_BOOT, seed: int = 1,
                 values: np.ndarray | None = None):
        self.codes, uniq = pd.factorize(df['sess_ny'].to_numpy())
        self.S = len(uniq)
        rng = np.random.default_rng(seed)
        self.W = rng.multinomial(self.S, np.full(self.S, 1.0 / self.S), size=n_boot).astype(np.float64)
        self.R = tp_matrix(df) if values is None else np.asarray(values, dtype=np.float64)

    def means(self, mask: np.ndarray) -> np.ndarray:
        """(n_boot, k) bootstrap distribution of the column means of the masked trades."""
        c = self.codes[mask]
        cnt = np.bincount(c, minlength=self.S).astype(np.float64)
        sums = np.column_stack([np.bincount(c, weights=self.R[mask, k], minlength=self.S)
                                for k in range(self.R.shape[1])])
        den = self.W @ cnt
        with np.errstate(invalid='ignore', divide='ignore'):
            return (self.W @ sums) / den[:, None]


def seg_row(df: pd.DataFrame, mask: np.ndarray, boot: Boot | None, months: float) -> dict:
    """One segment's metrics (SPEC's list) for the rows of df selected by mask."""
    sub = df[mask]
    n = len(sub)
    row = {'n': n, 'per_month': n / months}
    if n == 0:
        return row
    mfe = sub['mfe_eod'].to_numpy()
    for x in XS:
        row[f'hit_{x:g}'] = float(np.mean(mfe >= x))
    R = boot.R[mask] if boot is not None else tp_matrix(sub)
    for k, tp in enumerate(TPS):
        row[f'exp_{tp:g}'] = float(R[:, k].mean())
    if boot is not None:
        bm = boot.means(mask)
        for k, tp in enumerate(TPS):
            lo, hi = np.nanpercentile(bm[:, k], [2.5, 97.5])
            row[f'lo_{tp:g}'], row[f'hi_{tp:g}'] = float(lo), float(hi)
    row['med_maxR'] = float(np.median(mfe))
    row['med_tmax'] = float(np.median(sub['t_max'].to_numpy()))
    row['sessions'] = int(sub['sess_ny'].nunique())
    return row


def diff_ci(boot: Boot, mask_a: np.ndarray, mask_b: np.ndarray) -> dict:
    """mean(a) - mean(b) per TP with a 95% session-bootstrap CI (shared weights)."""
    a, b = boot.R[mask_a].mean(axis=0), boot.R[mask_b].mean(axis=0)
    d = boot.means(mask_a) - boot.means(mask_b)
    out = {}
    for k, tp in enumerate(TPS):
        lo, hi = np.nanpercentile(d[:, k], [2.5, 97.5])
        out[f'd_{tp:g}'] = float(a[k] - b[k])
        out[f'dlo_{tp:g}'], out[f'dhi_{tp:g}'] = float(lo), float(hi)
        out[f'p_le0_{tp:g}'] = float(np.mean(d[:, k] <= 0))
    return out


def fmt_table(df: pd.DataFrame, cols: list[str], floatfmt: str = '{:.3f}') -> str:
    """Markdown table of selected columns (ints plain, floats with floatfmt)."""
    head = '| ' + ' | '.join(cols) + ' |'
    sep = '|' + '|'.join('---' for _ in cols) + '|'
    lines = [head, sep]
    for _, r in df[cols].iterrows():
        cells = []
        for c in cols:
            v = r[c]
            if isinstance(v, (float, np.floating)):
                cells.append('' if np.isnan(v) else floatfmt.format(v))
            else:
                cells.append(str(v))
        lines.append('| ' + ' | '.join(cells) + ' |')
    return '\n'.join(lines)
