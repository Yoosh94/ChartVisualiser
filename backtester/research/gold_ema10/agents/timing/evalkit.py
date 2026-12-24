"""
Segment statistics per SPEC's evaluation protocol, shared by the timing scripts.

- Hit-rate curve P(mfe_<h> >= x), expectancy for fixed TPs (engine.tp_outcome_r, gross), median
  max R / t_max, ambiguous-fill share, median stop in dollars.
- 95% CIs from a bootstrap by NY session: every session gets a Poisson(1) weight per replicate.
  One weight matrix is shared by all segments, so the difference between two segments is a
  paired bootstrap (same resampled days on both sides).
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
import engine as E  # noqa: E402

R_LEVELS = (0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0)
TPS = (1.0, 1.5, 2.0, 3.0)
MONTH_S = 30.4375 * 86400
DATA_START_TS = int(pd.Timestamp('2020-01-02', tz='UTC').timestamp())
DATA_END_TS = int(pd.Timestamp('2026-09-22', tz='UTC').timestamp())
IS_MONTHS = (E.OOS_START_TS - DATA_START_TS) / MONTH_S
OOS_MONTHS = (DATA_END_TS - E.OOS_START_TS) / MONTH_S

OUTCOME_KEEP = (['trade_id', 'risk', 'amb_fill', 't_max', 't_stop', 'mae_eod', 'r_stop']
                + ['mfe_' + h for h in E.HORIZON_KEYS] + ['rclose_' + h for h in E.HORIZON_KEYS]
                + ['stopped_eod'] + ['t_%gR' % x for x in E.R_TARGETS])


class Booter:
    """Session-bootstrap helper; build once from every session that can appear."""

    def __init__(self, sessions: np.ndarray, n_boot: int = 2000, seed: int = 11):
        self.sess = np.unique(np.asarray(sessions))
        rng = np.random.default_rng(seed)
        self.W = rng.poisson(1.0, size=(n_boot, len(self.sess))).astype(np.float32)

    def _sums(self, r: np.ndarray, sess: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        idx = np.searchsorted(self.sess, sess)
        S = len(self.sess)
        r = r.reshape(len(r), -1)
        sums = np.stack([np.bincount(idx, weights=r[:, j], minlength=S) for j in range(r.shape[1])], 1)
        cnt = np.bincount(idx, minlength=S).astype(np.float64)
        return sums, cnt

    def boot_means(self, r: np.ndarray, sess: np.ndarray) -> np.ndarray:
        """(n_boot, k) bootstrap replicates of the mean of each column of r."""
        sums, cnt = self._sums(r, sess)
        with np.errstate(invalid='ignore', divide='ignore'):
            return (self.W @ sums) / (self.W @ cnt)[:, None]

    def ci(self, r: np.ndarray, sess: np.ndarray) -> np.ndarray:
        """(2, k) 95% percentile CI of the mean of each column of r."""
        return np.nanpercentile(self.boot_means(r, sess), [2.5, 97.5], axis=0)

    def diff_ci(self, ra: np.ndarray, sa: np.ndarray, rb: np.ndarray, sb: np.ndarray) -> np.ndarray:
        """(3, k): point difference mean(a) - mean(b) and its paired 95% CI."""
        d = self.boot_means(ra, sa) - self.boot_means(rb, sb)
        point = ra.reshape(len(ra), -1).mean(0) - rb.reshape(len(rb), -1).mean(0)
        return np.vstack([point, np.nanpercentile(d, [2.5, 97.5], axis=0)])


def valid(df: pd.DataFrame) -> pd.DataFrame:
    """Drop trades whose stop is not below the fill (risk <= 0 -> NaN outcomes)."""
    return df[np.isfinite(df['mfe_eod'].to_numpy()) & (df['risk'].to_numpy() > 0)]


AMB_VARIANTS = ('pess', 'mid', 'opt')


def add_fill_bar(df: pd.DataFrame, m1: dict) -> pd.DataFrame:
    """Attach the fill bar's OHLC in trade space (shorts mirrored) for amb_variant."""
    k = df['fill_k'].to_numpy()
    d = df['dir'].to_numpy()
    df = df.copy()
    df['fb_o'] = d * m1['o'][k]
    df['fb_c'] = d * m1['c'][k]
    df['fb_h'] = np.where(d == 1, m1['h'][k], -m1['l'][k])
    return df


def amb_variant(df: pd.DataFrame, variant: str) -> pd.DataFrame:
    """Trades under one treatment of ambiguous fill bars (the 1m fill bar also reached the stop).

    pess : engine rule -- full loss, max R 0.
    mid  : O-H-L-C path heuristic. An up-close fill bar (close > open, trade space) is taken to have
           made its low first: without a gap the order was not filled yet, so fixed/next would have
           been cancelled (trade removed); for trail the trade would have survived, approximated by
           removing it too. Otherwise the high came first: the trade is still stopped in that bar,
           but its excursion to the bar's high counts, so a TP inside that range is a win.
    opt  : every ambiguous fill removed (exact upper bound for fixed/next).
    """
    if variant == 'pess':
        return df
    amb = df['amb_fill'].to_numpy() == 1
    if variant == 'opt':
        return df[~amb]
    if variant != 'mid':
        raise ValueError(variant)
    E_ = df['dir'].to_numpy() * df['fill_px'].to_numpy()
    gap = df['fb_o'].to_numpy() >= E_ - 1e-9              # filled at the bar's open
    bull = df['fb_c'].to_numpy() > df['fb_o'].to_numpy()
    drop = amb & bull & ~gap
    hi_first = amb & ~bull
    out = df[~drop].copy()
    hf = hi_first[~drop]
    mfe_hf = np.minimum((out['fb_h'].to_numpy() - E_[~drop]) / out['risk'].to_numpy(), E.MAX_R_CAP)
    for hk in E.HORIZON_KEYS:
        col = out['mfe_' + hk].to_numpy().copy()
        col[hf] = mfe_hf[hf]
        out['mfe_' + hk] = col
    for x in E.R_TARGETS:
        col = out['t_%gR' % x].to_numpy().copy()
        col[hf] = np.where(mfe_hf[hf] >= x, 0.0, np.nan)
        out['t_%gR' % x] = col
    return out


def tp_matrix(df: pd.DataFrame, horizon: str = 'eod', tps=TPS) -> np.ndarray:
    return np.column_stack([E.tp_outcome_r(df, tp, horizon) for tp in tps])


def seg_stats(df: pd.DataFrame, booter: Booter | None, months: float, horizon: str = 'eod',
              tps=TPS) -> dict:
    """Protocol metrics for one set of trades (already restricted to IS or OOS)."""
    n = len(df)
    out = {'n': n, 'per_month': n / months if months else np.nan}
    if n == 0:
        return out
    mfe = df['mfe_' + horizon].to_numpy()
    for x in R_LEVELS:
        out[f'P>={x:g}R'] = float(np.mean(mfe >= x))
    R = tp_matrix(df, horizon, tps)
    exp = R.mean(0)
    ci = booter.ci(R, df['sess_ny'].to_numpy()) if booter is not None and n >= 20 else np.full((2, len(tps)), np.nan)
    for j, tp in enumerate(tps):
        out[f'exp_tp{tp:g}'] = float(exp[j])
        out[f'lo_tp{tp:g}'] = float(ci[0, j])
        out[f'hi_tp{tp:g}'] = float(ci[1, j])
    out['med_maxR'] = float(np.median(mfe))
    out['med_tmax'] = float(np.median(df['t_max'].to_numpy()))
    out['amb_fill'] = float(np.mean(df['amb_fill'].to_numpy()))
    out['med_risk_usd'] = float(np.median(df['risk'].to_numpy()))
    return out


def table(df: pd.DataFrame, by, booter: Booter | None, months: float, horizon: str = 'eod',
          min_n: int = 0, tps=TPS) -> pd.DataFrame:
    """seg_stats for every group of `by` (column name or array), plus an 'ALL' row."""
    rows = []
    keys = df[by] if isinstance(by, str) else pd.Series(by, index=df.index)
    for k, g in df.groupby(keys, observed=True, sort=True):
        if len(g) >= min_n:
            rows.append({'segment': k, **seg_stats(g, booter, months, horizon, tps)})
    rows.append({'segment': 'ALL', **seg_stats(df, booter, months, horizon, tps)})
    return pd.DataFrame(rows)


def load_view(tf: int, ema_n: int, stops=('candle_b10', 'pivot'), extra_trade_cols=(),
              m1: dict | None = None) -> dict:
    """Load one universe and return {stop_type: trades joined with that stop's outcomes} with only
    the columns the timing analysis needs (the big frames are freed before returning). With `m1`,
    the fill bar's OHLC is attached for amb_variant."""
    import gc
    trades, outcomes = E.load_universe(tf, ema_n)
    if m1 is not None:
        trades = add_fill_bar(trades, m1)
        extra_trade_cols = tuple(extra_trade_cols) + ('fb_o', 'fb_c', 'fb_h')
    tcols = ['trade_id', 'tf', 'ema_n', 'mode', 'dir', 'fill_ts', 'lon_min', 'lon_dow', 'sess_ny',
             'sess_ldn', 'is_oos', 'year', 'sig', 'fill_k', 'fill_px', 'entry_level', 'atr_sig',
             'pend_bars'] + list(extra_trade_cols)
    trades = trades[tcols]
    out = {}
    for s in stops:
        o = outcomes.loc[outcomes['stop_type'] == s, ['stop_px'] + OUTCOME_KEEP]
        out[s] = trades.merge(o, on='trade_id', how='inner')
    del outcomes
    gc.collect()
    return out
