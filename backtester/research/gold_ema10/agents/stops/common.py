"""
Shared helpers for the `stops` agent (optimal stop + exits study; findings in reports/stops.md).

Everything here works in the engine's long / mirrored space: shorts are longs on negated prices,
so a stop is always a price *below* the (mirrored) fill. Stop variants are built from information
known at the signal candle's close (3m bars up to and including the signal bar, ATR14 at the signal
bar), exactly like engine.compute_stops, and simulated with engine.simulate_outcomes.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
import engine as E  # noqa: E402

REPORTS = ROOT / 'reports'
FEATURES = ROOT / 'features'
CACHE = ROOT / 'agents' / 'stops' / '_cache'     # regenerable intermediate results

FOCUS = (360, 600)                               # fills 06:00-10:00 London
XS = (0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0)         # hit-rate curve points (R)
TPS = (0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0)   # take-profit grid (R)
RANK_TPS = (1.0, 1.5, 2.0, 3.0)                  # ranking score = mean eod expectancy over these TPs
BOOT_B = 2000
# months per split, defined exactly as agents/timing/evalkit.py so trades/month match across agents
_MONTH_S = 30.4375 * 86400
IS_MONTHS = (E.OOS_START_TS - int(pd.Timestamp('2020-01-02', tz='UTC').timestamp())) / _MONTH_S
OOS_MONTHS = (int(pd.Timestamp('2026-09-22', tz='UTC').timestamp()) - E.OOS_START_TS) / _MONTH_S
TREATMENTS = ('pess', 'mid', 'opt')              # engine rule / evalkit 'mid' / all amb removed


# ---------------------------------------------------------------------------
# Data
# ---------------------------------------------------------------------------

class Ctx:
    """1m data, 3m bars (+EMA10, ATR14) and the universe, with lazily built mirrored copies."""

    def __init__(self, with_outcomes: bool = True):
        self.m1 = E.load_m1()
        b = E.make_bars(self.m1, 3)
        b['ema'] = E.ema(b['c'], 10)
        self.b = b
        self.atr = E.atr(b, 14)
        if with_outcomes:
            self.trades, self.outcomes = E.load_universe(3, 10)
        else:
            self.trades = E.load_universe(3, 10)[0]
            self.outcomes = None
        self._mir = None

    def side(self, d: int) -> tuple[dict, dict]:
        """(3m bars, 1m bars) in long space for direction d."""
        if d == 1:
            return self.b, self.m1
        if self._mir is None:
            self._mir = (E.mirror_bars(self.b), E.mirror_m1(self.m1))
        return self._mir


class Side:
    """Trades of one direction, with the mirrored inputs every stop rule needs."""

    def __init__(self, ctx: Ctx, d: int, pos: np.ndarray | None = None):
        tr = ctx.trades
        if pos is None:
            pos = np.flatnonzero(tr['dir'].to_numpy() == d)
        self.d = d
        self.pos = pos
        t = tr.iloc[pos]
        self.bb, self.mm = ctx.side(d)
        self.fill_k = t['fill_k'].to_numpy()
        self.E = d * t['fill_px'].to_numpy()
        self.lvl = d * t['entry_level'].to_numpy()
        self.sig = t['sig'].to_numpy()
        self.arm = t['arm'].to_numpy()
        self.first_sig = t['first_sig'].to_numpy()
        self.a = ctx.atr[self.sig]
        self.cl = self.bb['l'][self.sig]          # signal candle low (mirrored: short -> -high)
        self.ema = self.bb['ema'][self.sig]
        self._piv: dict[int, np.ndarray] = {}
        self._leg = None
        self._leg_run = None

    def pivots(self, k: int) -> np.ndarray:
        if k not in self._piv:
            self._piv[k] = E.pivot_lows(self.bb['l'], k)
        return self._piv[k]

    def leg_low(self) -> np.ndarray:
        """Engine `leg`: lowest low from the arming bar (the LAST wrong-side close) to the signal."""
        if self._leg is None:
            l = self.bb['l']
            self._leg = np.array([l[a:s + 1].min() for a, s in zip(self.arm, self.sig)])
        return self._leg

    def leg_run_low(self) -> np.ndarray:
        """`leg_run`: lowest low from the FIRST close of the wrong-side run that ends at the arming bar
        (consecutive 3m closes below the EMA, mirrored for shorts) through the signal bar."""
        if self._leg_run is None:
            c, e, l = self.bb['c'], self.bb['ema'], self.bb['l']
            wrong = c < e                                   # nan (EMA warm-up) compares False
            idx = np.arange(len(c))
            begins = wrong & ~np.r_[False, wrong[:-1]]
            run_start = np.maximum.accumulate(np.where(begins, idx, 0))
            rs = run_start[self.arm]
            self._leg_run = np.array([l[a:s + 1].min() for a, s in zip(rs, self.sig)])
        return self._leg_run


# ---------------------------------------------------------------------------
# Stop rules (each returns mirrored stop prices for a Side)
# ---------------------------------------------------------------------------

def pivot_stop(l, pivots, sig, candle, k, lb, nearest=False):
    """Confirmed k-pivot low at/below the candle low within `lb` bars of the signal (pivot j is
    usable only if j + k <= sig). Most recent such pivot, or with nearest=True the highest one
    (closest in price). Falls back to the candle low, like engine.compute_stops."""
    out = candle.copy()
    hi = np.searchsorted(pivots, sig - k, side='right')
    lo = np.searchsorted(pivots, sig - lb, side='left')
    for t in np.flatnonzero(hi > lo):
        pl = l[pivots[lo[t]:hi[t]]]
        ok = pl <= candle[t]
        if ok.any():
            out[t] = pl[ok].max() if nearest else pl[np.flatnonzero(ok)[-1]]
    return out


def r_candle(buf=0.0):
    return lambda s: s.cl - buf * s.a


def r_nbar(n, buf=0.0):
    """Lowest low of the last n 3m bars up to the signal bar."""
    def f(s):
        l = s.bb['l']
        out = l[s.sig].copy()
        for j in range(1, n):
            out = np.minimum(out, l[np.maximum(s.sig - j, 0)])
        return out - buf * s.a
    return f


def r_pivot(k=2, lb=40, buf=0.0, nearest=False):
    return lambda s: pivot_stop(s.bb['l'], s.pivots(k), s.sig, s.cl, k, lb, nearest) - buf * s.a


def r_leg(buf=0.0):
    return lambda s: s.leg_low() - buf * s.a


def r_leg_run(buf=0.0):
    return lambda s: s.leg_run_low() - buf * s.a


def r_atr(m):
    return lambda s: s.E - m * s.a


def r_ema(buf=0.0, with_candle=False):
    """Beyond the 3m EMA10 at the signal close (with_candle: beyond whichever of EMA / candle low
    is further away)."""
    return lambda s: (np.minimum(s.ema, s.cl) if with_candle else s.ema) - buf * s.a


def r_floor(base, r_min):
    """Widen the base stop to at least r_min x ATR from the fill."""
    return lambda s: np.minimum(base(s), s.E - r_min * s.a)


def r_cap(base, r_max):
    """Tighten the base stop to at most r_max x ATR from the fill."""
    return lambda s: np.maximum(base(s), s.E - r_max * s.a)


def variant_registry() -> dict:
    """Every stop variant searched in step 2, name -> (family, rule). Built-in equivalents:
    c000=candle, c010=candle_b10, piv_k2_lb40=pivot, leg=leg, atr100=atr10, atr150=atr15."""
    v = {}
    for b in (0, 0.05, 0.10, 0.15, 0.25, 0.35, 0.50, 0.75, 1.00):
        v['c%03d' % round(b * 100)] = ('candle', r_candle(b))
    for n in (2, 3, 5):
        v['nb%d' % n] = ('nbar', r_nbar(n))
        v['nb%d_b10' % n] = ('nbar', r_nbar(n, 0.10))
    for k in (1, 2, 3):
        for lb in (20, 40, 80):
            v['piv_k%d_lb%d' % (k, lb)] = ('pivot', r_pivot(k, lb))
        v['pivn_k%d_lb40' % k] = ('pivot', r_pivot(k, 40, nearest=True))
    for k in (1, 2):
        v['piv_k%d_lb40_b10' % k] = ('pivot', r_pivot(k, 40, 0.10))
    v['leg'] = ('leg', r_leg())
    v['leg_b10'] = ('leg', r_leg(0.10))
    v['legr'] = ('leg', r_leg_run())
    v['legr_b10'] = ('leg', r_leg_run(0.10))
    for m in (0.5, 0.75, 1.0, 1.25, 1.5, 2.0):
        v['atr%03d' % round(m * 100)] = ('atr', r_atr(m))
    for b in (0, 0.10, 0.25, 0.50):
        v['ema_b%03d' % round(b * 100)] = ('ema', r_ema(b))
    for b in (0, 0.10):
        v['emac_b%03d' % round(b * 100)] = ('ema', r_ema(b, with_candle=True))
    for base_name, base in (('c000', r_candle(0)), ('c010', r_candle(0.10)), ('c025', r_candle(0.25))):
        for r in (0.5, 0.75, 1.0):
            if base_name == 'c025' and r == 0.5:
                continue
            v['flr%03d_%s' % (round(r * 100), base_name)] = ('floor', r_floor(base, r))
    for base_name, base in (('piv', r_pivot(2, 40)), ('leg', r_leg())):
        for r in (1.0, 1.5, 2.0):
            v['cap%03d_%s' % (round(r * 100), base_name)] = ('cap', r_cap(base, r))
    return v


BUILTIN_EQUIV = {'c000': 'candle', 'c010': 'candle_b10', 'piv_k2_lb40': 'pivot', 'leg': 'leg',
                 'atr100': 'atr10', 'atr150': 'atr15'}


# ---------------------------------------------------------------------------
# Simulation
# ---------------------------------------------------------------------------

def mirrored_stops(ctx: Ctx, rules: dict, d: int, pos=None) -> tuple[Side, np.ndarray]:
    s = Side(ctx, d, pos)
    return s, np.column_stack([rule(s) for rule in rules.values()])


def run_variants(ctx: Ctx, rules: dict, keep=('mfe_eod', 'rclose_eod', 'stopped_eod', 'amb_fill', 't_max'),
                 chunk: int = 6000) -> dict:
    """Simulate every rule for every trade in ctx.trades (both directions).

    Returns {'names', 'stop_px' (S, N) real prices, 'risk' (S, N) $, 'risk_atr' (S, N),
    <col> (S, N) float32 for col in keep}, rows aligned with ctx.trades.
    """
    names = list(rules)
    S, N = len(names), len(ctx.trades)
    ci = [E.OUTCOME_COLS.index(c) for c in keep]
    res = {'names': names, 'stop_px': np.full((S, N), np.nan), 'risk': np.full((S, N), np.nan),
           'risk_atr': np.full((S, N), np.nan, dtype=np.float32)}
    for c in keep:
        res[c] = np.full((S, N), np.nan, dtype=np.float32)
    for d in (1, -1):
        s, st = mirrored_stops(ctx, rules, d)
        res['stop_px'][:, s.pos] = (d * st).T
        risk = s.E[:, None] - st
        res['risk'][:, s.pos] = risk.T
        res['risk_atr'][:, s.pos] = (risk / s.a[:, None]).T
        for a in range(0, len(s.pos), chunk):
            z = slice(a, a + chunk)
            out = E.simulate_outcomes(s.mm, s.fill_k[z], s.E[z], st[z])
            p = s.pos[z]
            for c, j in zip(keep, ci):
                res[c][:, p] = out[:, :, j].T
    return res


def full_outcomes(ctx: Ctx, rule, name: str, chunk: int = 6000) -> pd.DataFrame:
    """Outcomes for one stop rule for every trade, in the exact engine outcomes format."""
    parts = []
    for d in (1, -1):
        s, st = mirrored_stops(ctx, {name: rule}, d)
        out = np.concatenate([E.simulate_outcomes(s.mm, s.fill_k[a:a + chunk], s.E[a:a + chunk],
                                                  st[a:a + chunk]) for a in range(0, len(s.pos), chunk)])
        oc = pd.DataFrame(out[:, 0, :], columns=E.OUTCOME_COLS)
        oc.insert(0, 'trade_id', ctx.trades['trade_id'].to_numpy()[s.pos])
        oc.insert(1, 'stop_type', name)
        oc.insert(2, 'stop_px', d * st[:, 0])
        oc.insert(3, 'risk', s.E - st[:, 0])
        oc.insert(4, 'risk_atr', oc['risk'].to_numpy() / s.a)
        oc['_pos'] = s.pos
        parts.append(oc)
    oc = pd.concat(parts, ignore_index=True).sort_values('_pos').drop(columns='_pos')
    oc['stop_type'] = oc['stop_type'].astype('category')
    return oc.reset_index(drop=True)


# ---------------------------------------------------------------------------
# Intrabar path heuristic (step 4). The engine is conservative: a 1m bar that touches the stop is a
# stop and its high is ignored, so a fill bar that touches the stop is a full loss with max-R 0.
# The heuristic assumes a bullish 1m bar (close > open) went O->L->H->C and any other bar O->H->L->C.
# ---------------------------------------------------------------------------

# Modes whose pending order is cancelled by a trade through the signal candle's low (engine.find_fills
# after the verifier's fix: only `fixed`; `next` is simply live for one candle, `trail` re-anchors).
CANCEL_MODES = ('fixed',)


def fill_bar_paths(s: Side, mode: np.ndarray) -> dict:
    """Fill-bar classification under the path heuristic (mirrored space), per trade of Side s.

    low_first : bullish fill bar that opened at/below the entry level -> its low printed before the
                fill, so that low cannot stop the trade; the lowest post-fill price in the bar is
                min(fill, close)
    cancel    : `fixed` mode and the signal candle's low (the cancel level) traded before the fill:
                low_first with the low at/below it, or the bar opened at/below it -> the order would
                have been cancelled before filling (no trade)
    high_first: the bar's high came after the fill but before its low (bearish/doji bar, any open)
    """
    k = s.fill_k
    O, H, L, Cc = s.mm['o'][k], s.mm['h'][k], s.mm['l'][k], s.mm['c'][k]
    bull = Cc > O
    low_first = bull & (O <= s.lvl)
    cancel = ((low_first & (L <= s.cl)) | (O <= s.cl)) & np.isin(mode, CANCEL_MODES)
    return {'O': O, 'H': H, 'L': L, 'C': Cc, 'low_first': low_first, 'cancel': cancel,
            'high_first': ~bull, 'post_low': np.where(low_first, np.minimum(s.E, Cc), L)}


def fill_bar_trade_space(ctx: Ctx) -> dict:
    """Fill 1m bar OHLC in trade space (shorts negated, high = the favourable extreme) for every
    trade, plus the fill price in trade space - the inputs of agents/timing/evalkit.amb_variant."""
    tr = ctx.trades
    k = tr['fill_k'].to_numpy()
    d = tr['dir'].to_numpy()
    m1 = ctx.m1
    return {'E': d * tr['fill_px'].to_numpy(), 'fb_o': d * m1['o'][k], 'fb_c': d * m1['c'][k],
            'fb_h': np.where(d == 1, m1['h'][k], -m1['l'][k])}


def amb_treatment(variant: str, amb, fb: dict, risk, mfe, rows=slice(None)):
    """The study-wide ambiguous-fill treatments of agents/timing/evalkit.amb_variant, on arrays.

    pess : engine rule (unchanged).
    mid  : up-close fill bar (trade space) that did not gap through the entry -> its low came first ->
           trade removed (fixed: order cancelled; trail/next: the survivor is approximated by removal);
           otherwise the high came first -> still stopped, but its max-R is the bar's high.
    opt  : every ambiguous fill removed (an upper bound only in fixed mode).
    Returns (keep mask, max-R array). `rows` selects the trades that amb/risk/mfe refer to.
    """
    amb = np.asarray(amb) == 1
    mfe = np.asarray(mfe, dtype=np.float64)
    if variant == 'pess':
        return np.ones(len(mfe), dtype=bool), mfe
    if variant == 'opt':
        return ~amb, mfe
    if variant != 'mid':
        raise ValueError(variant)
    Ep, o, c, h = fb['E'][rows], fb['fb_o'][rows], fb['fb_c'][rows], fb['fb_h'][rows]
    gap = o >= Ep - 1e-9
    bull = c > o
    drop = amb & bull & ~gap
    hi_first = amb & ~bull
    out = mfe.copy()
    risk = np.asarray(risk, dtype=np.float64)
    out[hi_first] = np.minimum((h[hi_first] - Ep[hi_first]) / risk[hi_first], E.MAX_R_CAP)
    return ~drop, out


def amb_mid_table(oc: pd.DataFrame, fb: dict, rows=slice(None)) -> tuple[np.ndarray, np.ndarray, pd.DataFrame]:
    """evalkit 'mid' applied to a whole engine-format outcome table (rows aligned with ctx.trades[rows]):
    returns (keep mask, high-first mask, table with every mfe_<h> and t_<x>R adjusted; rows kept)."""
    out = oc.copy()
    amb = oc['amb_fill'].to_numpy() == 1
    bull = fb['fb_c'][rows] > fb['fb_o'][rows]
    hi_first = amb & ~bull
    keep = None
    for hk in E.HORIZON_KEYS:
        keep, m = amb_treatment('mid', oc['amb_fill'].to_numpy(), fb, oc['risk'].to_numpy(),
                                oc['mfe_' + hk].to_numpy(), rows=rows)
        out['mfe_' + hk] = m
    mfe_hf = out['mfe_eod'].to_numpy()
    for x in E.R_TARGETS:
        col = out['t_%gR' % x].to_numpy().astype(np.float64)
        col[hi_first] = np.where(mfe_hf[hi_first] >= x, 0.0, np.nan)
        out['t_%gR' % x] = col
    return keep, hi_first, out


def simulate_outcomes_path(m1: dict, fill_k, fill_px, stops, l0=None, hf0=None,
                           stop_bar: bool = False) -> np.ndarray:
    """engine.simulate_outcomes with optional intrabar-path hooks (identical output when unused).

    l0      : (N,) low to use for the fill bar (nan = the bar's own low), e.g. its post-fill low
    hf0     : (N,) bool, the fill bar's high came before any stop hit in that bar -> if stopped in
              the fill bar its high still counts toward max-R / targets
    stop_bar: also credit the stop bar's high when that bar is bearish (close < open) and opened
              above the stop (O->H->L: the high printed before the stop)
    """
    ts_all, h_all, l_all, c_all, o_all = m1['ts'], m1['h'], m1['l'], m1['c'], m1['o']
    end_idx = m1['sess_end_idx']
    hz = np.asarray(E.HORIZONS_MIN, dtype=np.int64) * 60
    xr = np.asarray(E.R_TARGETS)
    nH = len(E.HORIZON_KEYS)
    N, S = stops.shape
    out = np.full((N, S, len(E.OUTCOME_COLS)), np.nan, dtype=np.float32)

    for t in range(N):
        k0 = int(fill_k[t])
        k1 = int(end_idx[k0]) + 1
        Ep = float(fill_px[t])
        st = stops[t]
        risk = Ep - st
        bad = ~(risk > 0)
        risk = np.where(bad, np.nan, risk)

        h = h_all[k0:k1]
        l = l_all[k0:k1]
        if l0 is not None and np.isfinite(l0[t]):
            l = l.copy()
            l[0] = l0[t]
        ts = ts_all[k0:k1]
        n = k1 - k0
        cm = np.maximum.accumulate(h)
        lm = np.minimum.accumulate(l)

        sk = np.searchsorted(-lm, -st, side='left')
        stopped_any = sk < n
        sk_c = np.minimum(sk, n - 1)
        # bars [0, ske) have their highs counted before the stop
        credit = np.zeros(S, dtype=bool)
        if hf0 is not None and hf0[t]:
            credit |= stopped_any & (sk == 0)
        if stop_bar:
            ob, cb = o_all[k0 + sk_c], c_all[k0 + sk_c]
            credit |= stopped_any & (sk > 0) & (cb < ob) & (ob > st)
        ske = sk + credit

        hk = np.r_[np.searchsorted(ts, ts[0] + hz, side='left'), n]
        end = np.minimum(ske[:, None], hk[None, :])
        pos = end > 0
        mfe_px = np.where(pos, cm[np.maximum(end - 1, 0)], Ep)
        mfe = np.minimum((mfe_px - Ep) / risk[:, None], E.MAX_R_CAP)
        stopped = sk[:, None] < hk[None, :]

        exit_px = np.minimum(st, o_all[k0 + sk_c])
        exit_px = np.where(sk == 0, st, exit_px)
        r_stop = np.where(stopped_any, (exit_px - Ep) / risk, np.nan)
        mtm = (c_all[k0 + hk - 1][None, :] - Ep) / risk[:, None]
        rclose = np.where(stopped, r_stop[:, None], mtm)

        eod_end = end[:, -1]
        jmax = np.searchsorted(cm, mfe_px[:, -1], side='left')
        t_max = np.where(eod_end > 0, (ts[np.minimum(jmax, n - 1)] - ts[0]) / 60.0, 0.0)
        t_stop = np.where(stopped_any, (ts[sk_c] - ts[0]) / 60.0, np.nan)
        mae_end = np.minimum(sk, n)             # adverse side: bars before the stop bar, as the engine
        mae_px = np.where(mae_end > 0, lm[np.maximum(mae_end - 1, 0)], Ep)
        mae = np.where(stopped_any, np.maximum((Ep - exit_px) / risk, 1.0), (Ep - mae_px) / risk)

        tgt = Ep + xr[None, :] * risk[:, None]
        jt = np.searchsorted(cm, tgt.ravel(), side='left').reshape(tgt.shape)
        reached = jt < ske[:, None]
        t_x = np.where(reached, (ts[np.minimum(jt, n - 1)] - ts[0]) / 60.0, np.nan)

        row = out[t]
        row[:, 0:nH] = mfe
        row[:, nH:2 * nH] = stopped
        row[:, 2 * nH:3 * nH] = rclose
        row[:, 3 * nH + 0] = t_stop
        row[:, 3 * nH + 1] = t_max
        row[:, 3 * nH + 2] = mae
        row[:, 3 * nH + 3] = r_stop
        row[:, 3 * nH + 4] = (sk == 0)
        row[:, 3 * nH + 5:] = t_x
        if bad.any():
            row[bad, :] = np.nan
    return out


# ---------------------------------------------------------------------------
# Metrics
# ---------------------------------------------------------------------------

def tp_r(mfe, rclose, tp):
    """Per-trade R for a fixed TP (same rule as engine.tp_outcome_r with spread 0)."""
    return np.where(mfe >= tp, tp, rclose)


def boot_means(vals: np.ndarray, sess: np.ndarray, B: int = BOOT_B, seed: int = 0) -> np.ndarray:
    """Session-bootstrap distribution (B, T) of the per-trade mean of each column of vals (n, T):
    whole sessions are resampled with replacement (multinomial weights)."""
    vals = np.asarray(vals, dtype=np.float64)
    if vals.ndim == 1:
        vals = vals[:, None]
    _, inv = np.unique(sess, return_inverse=True)
    S = int(inv.max()) + 1
    sums = np.column_stack([np.bincount(inv, weights=vals[:, j], minlength=S) for j in range(vals.shape[1])])
    cnt = np.bincount(inv, minlength=S).astype(np.float64)
    w = np.random.default_rng(seed).multinomial(S, np.full(S, 1.0 / S), size=B).astype(np.float64)
    return (w @ sums) / (w @ cnt)[:, None]


class SessionBoot:
    """Session bootstrap with one weight matrix for a whole segment, so means of different trade
    subsets (e.g. two stops after different amb removals) are compared on the same resampled days."""

    def __init__(self, sess_all, B: int = BOOT_B, seed: int = 0):
        self.u = np.unique(np.asarray(sess_all))
        S = len(self.u)
        self.W = np.random.default_rng(seed).multinomial(S, np.full(S, 1.0 / S), size=B).astype(np.float64)

    def means(self, vals, sess) -> np.ndarray:
        """(B,) bootstrap replicates of the per-trade mean of vals."""
        idx = np.searchsorted(self.u, np.asarray(sess))
        S = len(self.u)
        sums = np.bincount(idx, weights=np.asarray(vals, dtype=np.float64), minlength=S)
        cnt = np.bincount(idx, minlength=S).astype(np.float64)
        with np.errstate(invalid='ignore', divide='ignore'):
            return (self.W @ sums) / (self.W @ cnt)

    def ci(self, vals, sess):
        return tuple(np.nanpercentile(self.means(vals, sess), [2.5, 97.5]))

    def diff_ci(self, va, sa, vb, sb):
        d = self.means(va, sa) - self.means(vb, sb)
        return float(np.mean(va) - np.mean(vb)), *np.nanpercentile(d, [2.5, 97.5])


def ci(vals, sess, B: int = BOOT_B, seed: int = 0):
    """(mean, lo, hi) with a 95% session-bootstrap CI, per column."""
    vals = np.asarray(vals, dtype=np.float64)
    bm = boot_means(vals, sess, B, seed)
    lo, hi = np.percentile(bm, [2.5, 97.5], axis=0)
    m = vals.mean(0) if vals.ndim > 1 else np.array([vals.mean()])
    return m, lo, hi


def seg_stats(mfe, rclose, sess, t_max=None, risk_atr=None, risk=None, amb=None, months=None,
              boot=True, tps=TPS, xs=XS) -> dict:
    """Hit-rate curve, eod expectancy per TP (+ session-bootstrap CI), and descriptors."""
    mfe = np.asarray(mfe, dtype=np.float64)
    ok = np.isfinite(mfe)
    mfe, rclose, sess = mfe[ok], np.asarray(rclose, dtype=np.float64)[ok], np.asarray(sess)[ok]
    n = len(mfe)
    out = {'n': n}
    if n == 0:
        return out
    if months:
        out['per_month'] = n / months
    for x in xs:
        out['p%g' % x] = float(np.mean(mfe >= x))
    R = np.column_stack([tp_r(mfe, rclose, tp) for tp in tps])
    ri = [list(tps).index(t) for t in RANK_TPS]
    score = R[:, ri].mean(1)
    for j, tp in enumerate(tps):
        out['e%g' % tp] = float(R[:, j].mean())
    out['e_hold'] = float(rclose.mean())
    out['score'] = float(score.mean())
    if boot and n >= 30:
        bm = boot_means(np.column_stack([R, score]), sess)
        lo, hi = np.percentile(bm, [2.5, 97.5], axis=0)
        for j, tp in enumerate(tps):
            out['e%g_lo' % tp], out['e%g_hi' % tp] = float(lo[j]), float(hi[j])
        out['score_lo'], out['score_hi'] = float(lo[-1]), float(hi[-1])
    out['med_maxR'] = float(np.median(mfe))
    if t_max is not None:
        out['med_tmax'] = float(np.nanmedian(np.asarray(t_max)[ok]))
    if risk_atr is not None:
        ra = np.asarray(risk_atr, dtype=np.float64)[ok]
        out['med_risk_atr'] = float(np.median(ra))
        mfe_atr = mfe * ra
        out['p1atr'] = float(np.mean(mfe_atr >= 1.0))
        out['p2atr'] = float(np.mean(mfe_atr >= 2.0))
    if risk is not None:
        out['med_risk_usd'] = float(np.median(np.asarray(risk)[ok]))
    if amb is not None:
        out['amb'] = float(np.mean(np.asarray(amb)[ok]))
    return out


def rw_curve(xs=XS) -> dict:
    return {'p%g' % x: 1.0 / (1.0 + x) for x in xs}


def fmt_table(df: pd.DataFrame, floatfmt: str = '.3f') -> str:
    """Plain GitHub markdown table (no tabulate dependency)."""
    cols = [str(c) for c in df.columns]
    idx_name = df.index.name or ''
    lines = ['| ' + ' | '.join([idx_name] + cols) + ' |',
             '|' + '---|' * (len(cols) + 1)]
    for i, row in df.iterrows():
        cells = []
        for v in row:
            if isinstance(v, (float, np.floating)):
                if not np.isfinite(v):
                    cells.append('')
                elif float(v).is_integer():
                    cells.append(str(int(v)))
                else:
                    cells.append(format(v, floatfmt))
            else:
                cells.append(str(v))
        lines.append('| ' + ' | '.join([str(i)] + cells) + ' |')
    return '\n'.join(lines)
