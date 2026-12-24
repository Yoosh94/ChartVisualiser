"""
Small statistics toolkit (no scipy on this machine).

- wilson: 95% Wilson score interval for a proportion.
- chi2_sf: chi-square survival function via the regularised upper incomplete gamma function.
- independence_test: chi-square test of independence for two label arrays with three p-values:
    p_asym  : chi-square distribution (df = (r-1)(c-1)),
    p_perm  : permutation of the outcome labels (treats days as exchangeable),
    p_shift : circular shifts of the outcome series by >= 30 days, which keeps each series' own
              autocorrelation (volatility clustering) and only breaks the link between them.
- adjusted_residual: Haberman's adjusted residual of one cell (≈ N(0,1) under independence).
- bh_qvalues: Benjamini-Hochberg false-discovery-rate adjusted p-values.
"""
from __future__ import annotations

import math

import numpy as np

Z95 = 1.959963984540054


def wilson(k, n, z: float = Z95):
    """(lo, hi) Wilson interval; works elementwise on arrays. nan where n == 0."""
    k = np.asarray(k, dtype=float)
    n = np.asarray(n, dtype=float)
    with np.errstate(invalid='ignore', divide='ignore'):
        p = k / n
        den = 1 + z * z / n
        centre = (p + z * z / (2 * n)) / den
        half = z * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return centre - half, centre + half


def _gammq(a: float, x: float) -> float:
    """Regularised upper incomplete gamma Q(a, x) (Numerical Recipes gser / gcf)."""
    if x <= 0:
        return 1.0
    gln = math.lgamma(a)
    if x < a + 1:                       # series for P, return 1 - P
        ap, s, d = a, 1.0 / a, 1.0 / a
        for _ in range(10000):
            ap += 1
            d *= x / ap
            s += d
            if abs(d) < abs(s) * 1e-15:
                break
        return max(0.0, 1.0 - s * math.exp(-x + a * math.log(x) - gln))
    tiny = 1e-300                       # Lentz continued fraction for Q
    b = x + 1 - a
    c = 1 / tiny
    d = 1 / b
    h = d
    for i in range(1, 10000):
        an = -i * (i - a)
        b += 2
        d = an * d + b
        d = tiny if abs(d) < tiny else d
        c = b + an / c
        c = tiny if abs(c) < tiny else c
        d = 1 / d
        de = d * c
        h *= de
        if abs(de - 1) < 1e-15:
            break
    return math.exp(-x + a * math.log(x) - gln) * h


def chi2_sf(x: float, df: int) -> float:
    return _gammq(df / 2.0, x / 2.0)


def norm_sf(z):
    """Upper tail of the standard normal; elementwise."""
    z = np.asarray(z, dtype=float)
    return 0.5 * np.vectorize(math.erfc)(z / math.sqrt(2.0))


def _codes(x) -> tuple[np.ndarray, int]:
    _, inv = np.unique(np.asarray(x), return_inverse=True)
    return inv.astype(np.int64), int(inv.max()) + 1


def _chi2_batch(a: np.ndarray, bb: np.ndarray, r: int, c: int, inv_e: np.ndarray, n: int) -> np.ndarray:
    """Chi-square statistic for each row of bb (outcome codes) against fixed a. Margins are
    identical in every row (a permutation / shift of the same labels), so X2 = sum(O^2/E) - N."""
    m = bb.shape[0]
    codes = (a[None, :] * c + bb) + (np.arange(m, dtype=np.int64) * (r * c))[:, None]
    t = np.bincount(codes.ravel(), minlength=m * r * c).reshape(m, r * c).astype(float)
    return (t * t) @ inv_e - n


def independence_test(x, y, n_perm: int = 10000, min_shift: int = 30, seed: int = 7,
                      chunk: int = 500) -> dict:
    """Chi-square test of independence between label arrays x (condition) and y (outcome),
    given in time order. Returns the statistic, df, Cramer's V and the three p-values."""
    a, r = _codes(x)
    b, c = _codes(y)
    n = len(a)
    tab = np.bincount(a * c + b, minlength=r * c).reshape(r, c).astype(float)
    e = np.outer(tab.sum(1), tab.sum(0)) / n
    stat = float(((tab - e) ** 2 / e).sum())
    df = (r - 1) * (c - 1)
    inv_e = (1.0 / e).ravel()
    rng = np.random.default_rng(seed)
    ge = 0
    done = 0
    while done < n_perm:
        m = min(chunk, n_perm - done)
        bb = rng.permuted(np.tile(b, (m, 1)), axis=1)
        ge += int((_chi2_batch(a, bb, r, c, inv_e, n) >= stat - 1e-9).sum())
        done += m
    p_perm = (ge + 1) / (n_perm + 1)
    shifts = np.arange(min_shift, n - min_shift + 1)
    ge_s = 0
    for s0 in range(0, len(shifts), chunk):
        ks = shifts[s0:s0 + chunk]
        bb = b[(np.arange(n)[None, :] - ks[:, None]) % n]
        ge_s += int((_chi2_batch(a, bb, r, c, inv_e, n) >= stat - 1e-9).sum())
    p_shift = (ge_s + 1) / (len(shifts) + 1)
    v = math.sqrt(stat / (n * max(1, min(r, c) - 1)))
    return {'n': n, 'rows': r, 'cols': c, 'df': df, 'chi2': stat, 'cramers_v': v,
            'p_asym': chi2_sf(stat, df), 'p_perm': p_perm, 'n_perm': n_perm,
            'p_shift': p_shift, 'n_shift': int(len(shifts))}


def adjusted_residual(o: float, row: float, col: float, n: float) -> float:
    """(O - E) / sqrt(E (1 - row/N)(1 - col/N)) for one cell (or a union of cells)."""
    if n <= 0 or row <= 0 or col <= 0 or row >= n or col >= n:
        return float('nan')
    e = row * col / n
    return (o - e) / math.sqrt(e * (1 - row / n) * (1 - col / n))


def bh_qvalues(p) -> np.ndarray:
    """Benjamini-Hochberg adjusted p-values (nan entries are ignored and stay nan)."""
    p = np.asarray(p, dtype=float)
    out = np.full(len(p), np.nan)
    ok = ~np.isnan(p)
    pv = p[ok]
    m = len(pv)
    if m == 0:
        return out
    order = np.argsort(pv)
    ranked = pv[order] * m / np.arange(1, m + 1)
    q = np.minimum.accumulate(ranked[::-1])[::-1]
    res = np.empty(m)
    res[order] = np.minimum(q, 1.0)
    out[ok] = res
    return out
