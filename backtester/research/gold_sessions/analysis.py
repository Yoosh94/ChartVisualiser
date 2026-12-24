"""
Gold session-relationship analysis: conditional state distributions, direction, level breaks,
range relationships, stability (halves, years, window variant) and day-of-week breakdowns.

run() rebuilds everything from the 1m data and returns the results dict that build.py writes to
results.json; README describes its structure (it is written as the file's first key).
"""
from __future__ import annotations

import re

import numpy as np
import pandas as pd

import sessions_data as sd
import stats_utils as su

STATES = list(sd.STATES)
TRENDS = ('trend_up', 'trend_down')
GROUPS = {s: (s,) for s in STATES} | {'trend_any': TRENDS}
COND = STATES + ['trend_any']
DOW_NAME = ('Mon', 'Tue', 'Wed', 'Thu', 'Fri')
PERIODS = {'all': None, 'h1': 1, 'h2': 2}
PERIOD_LABEL = {'all': '2020-2026', 'h1': '2020-2022', 'h2': '2023-2026'}

N_PERM = 10000
N_CALIBRATION_SHIFTS = 300
MIN_COMBO_N = 40
# "Consistent" = large (full sample), same side in both halves and in the core-hours variant.
CONSISTENT = {'min_n_condition': 100, 'lift_hi': 1.2, 'lift_lo': 0.8, 'half_hi': 1.1, 'half_lo': 0.9,
              'core_hi': 1.1, 'core_lo': 0.9}

PAIRS = (
    {'pair': 'asia_to_london', 'a': 'asia', 'b': 'london', 'lag': 0, 'kind': 'predictive',
     'label': 'Asia -> London (same day)'},
    {'pair': 'london_to_ny', 'a': 'london', 'b': 'ny', 'lag': 0, 'kind': 'predictive',
     'label': 'London -> New York (same day)'},
    {'pair': 'asia_to_ny', 'a': 'asia', 'b': 'ny', 'lag': 0, 'kind': 'predictive',
     'label': 'Asia -> New York (same day)'},
    {'pair': 'ny_to_next_asia', 'a': 'ny', 'b': 'asia', 'lag': 1, 'kind': 'predictive',
     'label': "New York -> next trading day's Asia"},
    {'pair': 'ny_to_next_london', 'a': 'ny', 'b': 'london', 'lag': 1, 'kind': 'predictive',
     'label': "New York -> next trading day's London"},
    {'pair': 'asia_given_ny', 'a': 'ny', 'b': 'asia', 'lag': 0, 'kind': 'descriptive',
     'label': 'Same-day Asia on days New York was ... (looking back)'},
    {'pair': 'london_given_ny', 'a': 'ny', 'b': 'london', 'lag': 0, 'kind': 'descriptive',
     'label': 'Same-day London on days New York was ... (looking back)'},
)
PAIR_BY_KEY = {p['pair']: p for p in PAIRS}
COMBINED = {'pair': 'asia_london_to_ny', 'kind': 'predictive',
            'label': '(Asia, London) -> New York (same day)'}
LEVEL_PAIRS = ('asia_to_london', 'london_to_ny', 'asia_to_ny')
LEVEL_LABEL = {'asia_to_london': 'London vs Asia', 'london_to_ny': 'New York vs London',
               'asia_to_ny': 'New York vs Asia'}
RANGE_PAIRS = ('asia_to_london', 'london_to_ny', 'ny_to_next_asia', 'asia_to_ny', 'ny_to_next_london')
DIRECTION_PAIRS = ('asia_to_london', 'london_to_ny', 'asia_to_ny', 'ny_to_next_asia', 'ny_to_next_london')

_FIELDS = ('open', 'high', 'low', 'close', 'range', 'er', 'rr', 'state', 'high_first', 'i0', 'i1')


# ---------------------------------------------------------------------------
# Frames
# ---------------------------------------------------------------------------

def pair_frame(t: pd.DataFrame, pr: dict) -> pd.DataFrame:
    """One row per day where both sessions of the pair have a state. Calendar fields (year, half,
    dow) are those of session A's day; for next-day pairs B is the following trading day."""
    a, b, lag = pr['a'], pr['b'], pr['lag']
    A = t.iloc[:len(t) - lag] if lag else t
    B = t.iloc[lag:] if lag else t
    df = pd.DataFrame({k: A[k].to_numpy() for k in ('date', 'year', 'half', 'dow', 'next_gap_days')})
    df['b_date'] = B['date'].to_numpy()
    for f in _FIELDS:
        df['a_' + f] = A[f'{a}_{f}'].to_numpy()
        df['b_' + f] = B[f'{b}_{f}'].to_numpy()
    return df[(df['a_state'] != '') & (df['b_state'] != '')].reset_index(drop=True)


def triple_frame(t: pd.DataFrame) -> pd.DataFrame:
    """Days where Asia, London and New York all have a state."""
    ok = (t['asia_state'] != '') & (t['london_state'] != '') & (t['ny_state'] != '')
    cols = ['date', 'year', 'half', 'dow'] + [f'{s}_{f}' for s in sd.SESSIONS for f in _FIELDS]
    return t.loc[ok, cols].reset_index(drop=True)


def _period(df: pd.DataFrame, period: str) -> pd.DataFrame:
    h = PERIODS[period]
    return df if h is None else df[df['half'] == h]


def _sign(state) -> np.ndarray:
    s = np.asarray(state)
    return np.where(s == 'trend_up', 1, np.where(s == 'trend_down', -1, 0))


# ---------------------------------------------------------------------------
# Conditional state tables
# ---------------------------------------------------------------------------

def cond_table(a_state, b_state, conds=COND, outs=COND) -> pd.DataFrame:
    """P(B in outcome group | A in condition group) for every pair of groups, with n, Wilson CI,
    base rate, lift and the cell's adjusted residual z / two-sided p."""
    a_state = np.asarray(a_state)
    b_state = np.asarray(b_state)
    n_tot = len(a_state)
    bm = {o: np.isin(b_state, GROUPS[o]) for o in outs}
    rows = []
    for c in conds:
        am = np.isin(a_state, GROUPS[c]) if c in GROUPS else (a_state == c)
        nc = int(am.sum())
        for o in outs:
            k = int((am & bm[o]).sum())
            nb = int(bm[o].sum())
            rows.append((c, o, nc, k, nb, n_tot, su.adjusted_residual(k, nc, nb, n_tot)))
    df = pd.DataFrame(rows, columns=['condition_state', 'outcome_state', 'n_condition', 'n',
                                     'n_outcome', 'n_total', 'z'])
    with np.errstate(invalid='ignore', divide='ignore'):
        df['p'] = df['n'] / df['n_condition'].where(df['n_condition'] > 0)
        df['base'] = df['n_outcome'] / df['n_total']
        df['lift'] = df['p'] / df['base']
    df['lo'], df['hi'] = su.wilson(df['n'], df['n_condition'])
    df['p_cell'] = 2 * su.norm_sf(np.abs(df['z'].to_numpy()))
    return df


_KEY = ['condition_state', 'outcome_state']
_HALF_COLS = ['n_condition', 'n', 'p', 'base', 'lift']


def _with_halves(frames: dict[str, pd.DataFrame]) -> pd.DataFrame:
    out = frames['all'].copy()
    for h, pre in (('h1', 'half1_'), ('h2', 'half2_')):
        x = frames[h][_KEY + _HALF_COLS].rename(columns={c: pre + c for c in _HALF_COLS})
        out = out.merge(x, on=_KEY, how='left')
    return out


def conditional(pf: dict[str, dict[str, pd.DataFrame]]) -> pd.DataFrame:
    """All conditional cells for every pair and variant (periods as half1_/half2_ columns)."""
    parts = []
    for v, frames in pf.items():
        for pr in PAIRS:
            df = frames[pr['pair']]
            tabs = {p: cond_table(_period(df, p)['a_state'], _period(df, p)['b_state']) for p in PERIODS}
            x = _with_halves(tabs)
            x.insert(0, 'variant', v)
            x.insert(1, 'pair', pr['pair'])
            x.insert(2, 'kind', pr['kind'])
            parts.append(x)
    return pd.concat(parts, ignore_index=True)


def _attach_core(cond: pd.DataFrame, key: list[str]) -> pd.DataFrame:
    """Attach the core-hours variant's numbers for the same cell to the default rows."""
    d = cond[cond['variant'] == 'default'].copy()
    c = cond[cond['variant'] == 'core'][key + ['n_condition', 'p', 'base', 'lift']]
    c = c.rename(columns={k: 'core_' + k for k in ('n_condition', 'p', 'base', 'lift')})
    d = d.merge(c, on=key, how='left')
    rest = cond[cond['variant'] != 'default']
    return pd.concat([d, rest], ignore_index=True)


def consistent_rule(n_condition, lift, h1, h2, core) -> np.ndarray:
    r = CONSISTENT
    up = (lift >= r['lift_hi']) & (h1 >= r['half_hi']) & (h2 >= r['half_hi']) & (core >= r['core_hi'])
    dn = (lift <= r['lift_lo']) & (h1 <= r['half_lo']) & (h2 <= r['half_lo']) & (core <= r['core_lo'])
    return (n_condition >= r['min_n_condition']) & (up | dn)


def consistent_flag(df: pd.DataFrame) -> np.ndarray:
    return consistent_rule(*(df[c].to_numpy(float) for c in
                             ('n_condition', 'lift', 'half1_lift', 'half2_lift', 'core_lift')))


def _state_codes(t: pd.DataFrame, s: str) -> np.ndarray:
    st = t[f'{s}_state'].to_numpy()
    out = np.full(len(st), -1, dtype=np.int64)
    for i, name in enumerate(STATES):
        out[st == name] = i
    return out


def _lift_grid(a: np.ndarray, b: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Lift and row counts on the 6 x 6 group grid (COND order) from state codes 0..4."""
    t = np.bincount(a * 5 + b, minlength=25).reshape(5, 5).astype(float)
    g = np.zeros((6, 6))
    g[:5, :5] = t
    g[5, :5] = t[0] + t[1]
    g[:5, 5] = t[:, 0] + t[:, 1]
    g[5, 5] = t[:2, :2].sum()
    n = t.sum()
    rows = np.r_[t.sum(1), t[:2].sum()]
    cols = np.r_[t.sum(0), t[:, :2].sum()]
    with np.errstate(invalid='ignore', divide='ignore'):
        lift = (g / rows[:, None]) / (cols[None, :] / n)
    return lift, rows


def chance_calibration(tables: dict[str, pd.DataFrame], n_shifts: int = N_CALIBRATION_SHIFTS,
                       seed: int = 11) -> dict:
    """How many cells would the 'consistent' rule flag if the sessions were unrelated?

    Session B's whole series is circularly shifted by k >= 30 trading days (the same k in both
    window variants), which keeps each session's own volatility clustering and year-to-year drift
    but breaks the link between A and B; every predictive table is then recomputed and the rule
    re-applied. k = 0 reproduces the real count."""
    n_days = len(tables['default'])
    codes = {v: {s: _state_codes(t, s) for s in sd.SESSIONS} for v, t in tables.items()}
    half = tables['default']['half'].to_numpy()
    preds = [p for p in PAIRS if p['kind'] == 'predictive']

    def count(k: int) -> tuple[int, dict]:
        total, per_pair = 0, {}
        for pr in preds:
            ia = np.arange(n_days - pr['lag'])
            ib = (ia + pr['lag'] + k) % n_days
            res = {}
            for v in ('default', 'core'):
                a, b = codes[v][pr['a']][ia], codes[v][pr['b']][ib]
                ok = (a >= 0) & (b >= 0)
                res[v] = _lift_grid(a[ok], b[ok])
                if v == 'default':
                    for h in (1, 2):
                        m = ok & (half[ia] == h)
                        res[h] = _lift_grid(a[m], b[m])
            flag = consistent_rule(res['default'][1][:, None], res['default'][0], res[1][0], res[2][0], res['core'][0])
            per_pair[pr['pair']] = int(flag.sum())
            total += int(flag.sum())
        return total, per_pair

    observed, observed_pairs = count(0)
    rng = np.random.default_rng(seed)
    ks = rng.choice(np.arange(30, n_days - 30), size=n_shifts, replace=False)
    null = np.array([count(int(k))[0] for k in ks])
    return {'n_shifts': int(n_shifts), 'n_cells_tested': 36 * len(preds), 'observed_consistent': observed,
            'observed_by_pair': observed_pairs, 'null_mean': float(null.mean()),
            'null_median': float(np.median(null)), 'null_p95': float(np.quantile(null, 0.95)),
            'null_max': int(null.max()), 'p_value': float((1 + (null >= observed).sum()) / (1 + n_shifts)),
            'expected_false_share': float(min(1.0, null.mean() / observed)) if observed else None}


def conditional_by(pf_default: dict[str, pd.DataFrame], by: str) -> pd.DataFrame:
    """Default-variant cells per year or per day of week (A's day). base_group / lift_group use
    the base rate within that year / weekday."""
    parts = []
    for pr in PAIRS:
        df = pf_default[pr['pair']]
        overall = cond_table(df['a_state'], df['b_state'])[_KEY + ['base']].rename(columns={'base': 'base_all'})
        for g, x in df.groupby(by):
            t = cond_table(x['a_state'], x['b_state'])
            t = t.rename(columns={'base': 'base_group', 'lift': 'lift_group'}).merge(overall, on=_KEY)
            t.insert(0, 'pair', pr['pair'])
            t.insert(1, by, DOW_NAME[g] if by == 'dow' else int(g))
            parts.append(t)
    cols = ['pair', by] + _KEY + ['n_condition', 'n', 'p', 'lo', 'hi', 'base_group', 'lift_group', 'base_all']
    return pd.concat(parts, ignore_index=True)[cols]


def dow_heterogeneity(pf_default: dict[str, pd.DataFrame]) -> pd.DataFrame:
    """Does P(outcome | condition) differ between weekdays? 2 x 5 chi-square among condition days
    (condition 'all' = every day, i.e. whether the outcome's own base rate differs by weekday)."""
    rows = []
    for pr in PAIRS:
        df = pf_default[pr['pair']]
        for c in ['all'] + COND:
            x = df if c == 'all' else df[np.isin(df['a_state'], GROUPS[c])]
            for o in COND:
                y = np.isin(x['b_state'].to_numpy(), GROUPS[o]).astype(int)
                tab = pd.crosstab(x['dow'].to_numpy(), y).reindex(columns=[0, 1], fill_value=0).to_numpy(float)
                if tab.shape[0] < 2 or (tab.sum(0) == 0).any():
                    continue
                e = np.outer(tab.sum(1), tab.sum(0)) / tab.sum()
                stat = float(((tab - e) ** 2 / e).sum())
                dfree = tab.shape[0] - 1
                rows.append({'pair': pr['pair'], 'condition_state': c, 'outcome_state': o,
                             'n_condition': int(len(x)), 'chi2': stat, 'df': dfree,
                             'p': su.chi2_sf(stat, dfree), 'min_n_dow': int(tab.sum(1).min())})
    return pd.DataFrame(rows)


def chi2_tests(pf: dict[str, dict[str, pd.DataFrame]], tf: dict[str, pd.DataFrame]) -> pd.DataFrame:
    rows = []
    for v, frames in pf.items():
        for pr in PAIRS:
            if pr['kind'] == 'descriptive':      # same table as a predictive pair, transposed
                continue
            for p in PERIODS:
                df = _period(frames[pr['pair']], p)
                r = su.independence_test(df['a_state'].to_numpy(), df['b_state'].to_numpy(), N_PERM)
                rows.append({'variant': v, 'pair': pr['pair'], 'grid': '5x5', 'period': p} | r)
        for grid in ('5state', '4state'):
            for p in PERIODS:
                x = _combo_frame(_period(tf[v], p), grid)
                keep = x['combo'].map(x['combo'].value_counts()) >= MIN_COMBO_N
                r = su.independence_test(x.loc[keep, 'combo'].to_numpy(), x.loc[keep, 'ny_state'].to_numpy(), N_PERM)
                rows.append({'variant': v, 'pair': COMBINED['pair'], 'grid': grid + f'_n{MIN_COMBO_N}',
                             'period': p} | r)
    return pd.DataFrame(rows)


# ---------------------------------------------------------------------------
# (Asia, London) combined -> New York
# ---------------------------------------------------------------------------

def _four(state: pd.Series) -> np.ndarray:
    s = state.to_numpy()
    return np.where(np.isin(s, TRENDS), 'trend_any', s)


def _combo_frame(t3: pd.DataFrame, grid: str) -> pd.DataFrame:
    if grid == '5state':
        ca, cl = t3['asia_state'].to_numpy(), t3['london_state'].to_numpy()
    else:
        ca, cl = _four(t3['asia_state']), _four(t3['london_state'])
    return pd.DataFrame({'asia': ca, 'london': cl, 'combo': pd.Series(ca) + '|' + pd.Series(cl),
                         'ny_state': t3['ny_state'].to_numpy(), 'half': t3['half'].to_numpy()})


def combined(tf: dict[str, pd.DataFrame]) -> pd.DataFrame:
    """P(NY state | Asia state, London state). Default rows keep combos with n >= MIN_COMBO_N
    (full sample); base, lift and z use every day, so base is the average-day rate."""
    parts = []
    for v, t3 in tf.items():
        for grid in ('5state', '4state'):
            frames = {}
            for p in PERIODS:
                x = _combo_frame(_period(t3, p), grid)
                frames[p] = cond_table(x['combo'], x['ny_state'], conds=sorted(x['combo'].unique()))
            out = _with_halves(frames)
            if v == 'default':
                out = out[out['n_condition'] >= MIN_COMBO_N]
            out = out.copy()
            out.insert(0, 'variant', v)
            out.insert(1, 'pair', COMBINED['pair'])
            out.insert(2, 'grid', grid)
            ab = out['condition_state'].str.split('|', expand=True)
            out.insert(3, 'condition_asia', ab[0])
            out.insert(4, 'condition_london', ab[1])
            parts.append(out)
    return pd.concat(parts, ignore_index=True)


# ---------------------------------------------------------------------------
# Direction: continuation vs reversal
# ---------------------------------------------------------------------------

def _rate_row(num_mask, den_mask, base_each) -> dict:
    den = int(den_mask.sum())
    num = int((num_mask & den_mask).sum())
    base = float(np.mean(base_each[den_mask])) if den else float('nan')
    p = num / den if den else float('nan')
    lo, hi = su.wilson(num, den)
    return {'n_den': den, 'n_num': num, 'p': p, 'lo': float(lo), 'hi': float(hi), 'base': base,
            'lift': p / base if den and base > 0 else float('nan')}


def direction_rows(a_sign: np.ndarray, b_state: np.ndarray, b_high_first: np.ndarray,
                   a_state: np.ndarray, a_high_first: np.ndarray, sub_mask=None) -> list[dict]:
    """Continuation / reversal measures for one pair sample (see README['direction'])."""
    b_sign = _sign(b_state)
    p_up = np.mean(b_sign == 1)
    p_dn = np.mean(b_sign == -1)
    p_tr = p_up + p_dn
    tw_b = b_state == 'two_way'
    ok_hf = tw_b & ~np.isnan(b_high_first)
    p_hf = float(np.mean(b_high_first[ok_hf] == 1)) if ok_hf.any() else float('nan')
    sub = np.ones(len(a_sign), bool) if sub_mask is None else sub_mask
    rows = []
    for a_dir, sel in (('up', a_sign == 1), ('down', a_sign == -1), ('any', a_sign != 0)):
        sel = sel & sub
        same_base = np.where(a_sign == 1, p_up, p_dn)
        opp_base = np.where(a_sign == 1, p_dn, p_up)
        rows.append({'measure': 'b_trend_same', 'a_dir': a_dir} | _rate_row(b_sign == a_sign, sel & (a_sign != 0), same_base))
        rows.append({'measure': 'b_trend_opposite', 'a_dir': a_dir} | _rate_row(b_sign == -a_sign, sel & (a_sign != 0), opp_base))
        both = sel & (a_sign != 0) & (b_sign != 0)
        rows.append({'measure': 'continuation_if_both_trend', 'a_dir': a_dir}
                    | _rate_row(b_sign == a_sign, both, same_base / p_tr))
        # A trended, B was two-way: did B first push on in A's direction (then reverse)?
        ext_first = np.where(a_sign == 1, b_high_first == 1, b_high_first == 0)
        hf_base = np.where(a_sign == 1, p_hf, 1 - p_hf)
        rows.append({'measure': 'b_two_way_extends_first', 'a_dir': a_dir}
                    | _rate_row(ext_first, sel & (a_sign != 0) & ok_hf, hf_base))
    # A was two-way: does B trend in the direction of A's late swing (first extreme -> second)?
    tw_a = (a_state == 'two_way') & ~np.isnan(a_high_first) & sub
    late = np.where(a_high_first == 1, -1, 1)
    for a_dir, sel in (('late_up', tw_a & (late == 1)), ('late_down', tw_a & (late == -1)), ('any', tw_a)):
        same_base = np.where(late == 1, p_up, p_dn)
        rows.append({'measure': 'b_trend_with_a_late_swing', 'a_dir': a_dir} | _rate_row(b_sign == late, sel, same_base))
        rows.append({'measure': 'b_trend_against_a_late_swing', 'a_dir': a_dir}
                    | _rate_row(b_sign == -late, sel, np.where(late == 1, p_dn, p_up)))
        rows.append({'measure': 'continuation_of_a_late_swing_if_b_trends', 'a_dir': a_dir}
                    | _rate_row(b_sign == late, sel & (b_sign != 0), same_base / p_tr))
    return rows


def direction(pf: dict, tf: dict) -> pd.DataFrame:
    rows = []
    for v, frames in pf.items():
        for key in DIRECTION_PAIRS:
            for p in PERIODS:
                df = _period(frames[key], p)
                for r in direction_rows(_sign(df['a_state']), df['b_state'].to_numpy(),
                                        df['b_high_first'].to_numpy(float), df['a_state'].to_numpy(),
                                        df['a_high_first'].to_numpy(float)):
                    rows.append({'variant': v, 'pair': key, 'subgroup': '', 'period': p} | r)
        # London's trend carried into NY, split by what Asia did (direction relative to London)
        for p in PERIODS:
            t3 = _period(tf[v], p)
            ls, as_ = _sign(t3['london_state']), _sign(t3['asia_state'])
            subs = {'asia_same_trend': as_ == ls, 'asia_opposite_trend': as_ == -ls,
                    'asia_no_trend': as_ == 0, 'asia_consolidation': t3['asia_state'].to_numpy() == 'consolidation',
                    'asia_two_way': t3['asia_state'].to_numpy() == 'two_way', 'asia_any': np.ones(len(t3), bool)}
            for name, m in subs.items():
                for r in direction_rows(ls, t3['ny_state'].to_numpy(), t3['ny_high_first'].to_numpy(float),
                                        t3['london_state'].to_numpy(), t3['london_high_first'].to_numpy(float), m):
                    if r['measure'] in ('b_trend_same', 'b_trend_opposite', 'continuation_if_both_trend'):
                        rows.append({'variant': v, 'pair': COMBINED['pair'], 'subgroup': name, 'period': p} | r)
    return pd.DataFrame(rows)


# ---------------------------------------------------------------------------
# Levels: does B take out A's high / low?
# ---------------------------------------------------------------------------

def first_cross(m1: dict, i0: np.ndarray, i1: np.ndarray, level: np.ndarray, above: bool) -> np.ndarray:
    """First 1m row in [i0, i1) with high > level (above) or low < level (below); -1 if none."""
    lens = (i1 - i0).astype(np.int64)
    starts = np.r_[0, np.cumsum(lens)[:-1]]
    rows = np.repeat(i0 - starts, lens) + np.arange(lens.sum())
    run = np.repeat(np.arange(len(i0)), lens)
    hit = (m1['h'][rows] > level[run]) if above else (m1['l'][rows] < level[run])
    big = np.iinfo(np.int64).max
    first = np.minimum.reduceat(np.where(hit, rows, big), starts)
    return np.where(first == big, -1, first)


def level_flags(m1: dict, df: pd.DataFrame) -> pd.DataFrame:
    """Per-day level outcomes of B against A's range, plus the geometry at B's open: distances
    from B's open to A's high / low / close in units of B's usual range (its RR denominator)."""
    i0, i1 = df['b_i0'].to_numpy(np.int64), df['b_i1'].to_numpy(np.int64)
    ah, al, ac = (df[k].to_numpy(float) for k in ('a_high', 'a_low', 'a_close'))
    bo, bh, bl, bc = (df[k].to_numpy(float) for k in ('b_open', 'b_high', 'b_low', 'b_close'))
    b_usual = df['b_range'].to_numpy(float) / df['b_rr'].to_numpy(float)
    k_hi = first_cross(m1, i0, i1, ah, True)
    k_lo = first_cross(m1, i0, i1, al, False)
    f = pd.DataFrame({
        'above_high': bh > ah, 'below_low': bl < al,
        'close_above_close': bc > ac, 'close_below_close': bc < ac,
        'close_above_high': bc > ah, 'close_below_low': bc < al,
    })
    f['both'] = f['above_high'] & f['below_low']
    f['neither'] = ~f['above_high'] & ~f['below_low']
    f['both_ordered'] = f['both'] & (k_hi != k_lo)
    f['high_first'] = f['both_ordered'] & (k_hi < k_lo)
    f['x_high'] = (ah - bo) / b_usual
    f['x_low'] = (bo - al) / b_usual
    f['x_close'] = (ac - bo) / b_usual
    return f


_LEVEL_MEASURES = ('above_high', 'below_low', 'both', 'neither', 'close_above_close',
                   'close_above_high', 'close_below_low')
# Geometry each measure depends on (see level_flags); high_first_if_both uses both distances.
_LEVEL_GEOMETRY = {'above_high': ('x_high',), 'below_low': ('x_low',), 'both': ('x_high', 'x_low'),
                   'neither': ('x_high', 'x_low'), 'close_above_close': ('x_close',),
                   'close_below_close': ('x_close',), 'close_above_high': ('x_high',),
                   'close_below_low': ('x_low',), 'high_first': ('x_high', 'x_low')}


def _geo_expected(y: np.ndarray, X: np.ndarray, ok: np.ndarray) -> np.ndarray:
    """Per-day expected rate of y from the geometry alone: the mean of y over days (where ok) in the
    same quantile bin of X (1 feature: 20 bins; 2 features: 6 x 6 bins)."""
    n, k = X.shape
    nb = 20 if k == 1 else 6
    cell = np.zeros(n, np.int64)
    for j in range(k):
        edges = np.quantile(X[ok, j], np.linspace(0, 1, nb + 1)[1:-1])
        cell = cell * nb + np.searchsorted(edges, X[:, j], side='right')
    s = np.bincount(cell[ok], weights=y[ok].astype(float), minlength=nb ** k)
    c = np.bincount(cell[ok], minlength=nb ** k)
    rate = np.where(c > 0, s / np.maximum(c, 1), y[ok].mean())
    return rate[cell]


def _level_rows(f: pd.DataFrame, a_state: np.ndarray) -> list[dict]:
    rows = []
    sgn = _sign(a_state)
    base = {m: f[m].mean() for m in _LEVEL_GEOMETRY}
    both = f['both_ordered'].to_numpy()
    base['high_first'] = f.loc[both, 'high_first'].mean() if both.any() else float('nan')
    every = np.ones(len(f), bool)
    geo = {m: _geo_expected(f[m].to_numpy(), f[list(g)].to_numpy(float), both if m == 'high_first' else every)
           for m, g in _LEVEL_GEOMETRY.items()}

    def row(c, name, y, sel, exp_base, exp_geo):
        """exp_base / exp_geo: per-day expected rate (average day / same geometry at B's open)."""
        r = _rate_row(y, sel, np.broadcast_to(exp_base, len(f)))
        g = _rate_row(y, sel, exp_geo)
        return {'condition_state': c, 'measure': name} | r | {'geo_expected': g['base'], 'geo_lift': g['lift']}

    up = sgn == 1
    for c in ['all'] + COND:
        sel = every if c == 'all' else np.isin(a_state, GROUPS[c])
        for m in _LEVEL_MEASURES:
            rows.append(row(c, m, f[m].to_numpy(), sel, base[m], geo[m]))
        rows.append(row(c, 'high_first_if_both', f['high_first'].to_numpy(), sel & both,
                        base['high_first'], geo['high_first']))
        if c in ('trend_up', 'trend_down', 'trend_any'):
            for name, u, d in (('break_with_trend', 'above_high', 'below_low'),
                               ('break_against_trend', 'below_low', 'above_high'),
                               ('close_with_trend', 'close_above_close', 'close_below_close'),
                               ('close_beyond_extreme_with_trend', 'close_above_high', 'close_below_low')):
                y = np.where(up, f[u].to_numpy(), f[d].to_numpy())
                rows.append(row(c, name, y, sel, np.where(up, base[u], base[d]), np.where(up, geo[u], geo[d])))
            # the with-trend side first on a down day is the low first, i.e. 1 - P(high first)
            wf = np.where(up, f['high_first'].to_numpy(), ~f['high_first'].to_numpy())
            rows.append(row(c, 'with_trend_side_first_if_both', wf, sel & both,
                            np.where(up, base['high_first'], 1 - base['high_first']),
                            np.where(up, geo['high_first'], 1 - geo['high_first'])))
    return rows


def levels(m1: dict, pf: dict) -> pd.DataFrame:
    parts = []
    for v, frames in pf.items():
        for key in LEVEL_PAIRS:
            df = frames[key]
            f = level_flags(m1, df)
            res = {}
            for p in PERIODS:
                m = np.ones(len(df), bool) if PERIODS[p] is None else (df['half'].to_numpy() == PERIODS[p])
                res[p] = pd.DataFrame(_level_rows(f[m].reset_index(drop=True), df['a_state'].to_numpy()[m]))
            k = ['condition_state', 'measure']
            out = res['all']
            for p, pre in (('h1', 'half1_'), ('h2', 'half2_')):
                cols = ('n_den', 'p', 'base', 'lift', 'geo_expected', 'geo_lift')
                x = res[p][k + list(cols)].rename(columns={c: pre + c for c in cols})
                out = out.merge(x, on=k, how='left')
            out.insert(0, 'variant', v)
            out.insert(1, 'pair', key)
            parts.append(out)
    lv = pd.concat(parts, ignore_index=True)
    k = ['pair', 'condition_state', 'measure']
    core = lv[lv['variant'] == 'core'][k + ['n_den', 'p', 'lift', 'geo_lift']].rename(
        columns={'n_den': 'core_n_den', 'p': 'core_p', 'lift': 'core_lift', 'geo_lift': 'core_geo_lift'})
    d = lv[lv['variant'] == 'default'].merge(core, on=k, how='left')
    return pd.concat([d, lv[lv['variant'] == 'core']], ignore_index=True)


# ---------------------------------------------------------------------------
# Range relationships
# ---------------------------------------------------------------------------

def _spearman(x: np.ndarray, y: np.ndarray) -> float:
    return float(np.corrcoef(pd.Series(x).rank().to_numpy(), pd.Series(y).rank().to_numpy())[0, 1])


def range_corr(pf: dict) -> pd.DataFrame:
    rows = []
    for v, frames in pf.items():
        for key in RANGE_PAIRS:
            for p in PERIODS:
                df = _period(frames[key], p)
                x, y = np.log(df['a_rr'].to_numpy(float)), np.log(df['b_rr'].to_numpy(float))
                n = len(x)
                r = float(np.corrcoef(x, y)[0, 1])
                zc = np.arctanh(r)
                se = 1 / np.sqrt(n - 3)
                rows.append({'variant': v, 'pair': key, 'period': p, 'n': n, 'pearson_log_rr': r,
                             'lo': float(np.tanh(zc - su.Z95 * se)), 'hi': float(np.tanh(zc + su.Z95 * se)),
                             'spearman': _spearman(x, y)})
    return pd.DataFrame(rows)


def range_tercile(pf: dict) -> pd.DataFrame:
    """P(B outcome | tercile of A's RR); tercile cut points from each pair's full sample."""
    rows = []
    for v, frames in pf.items():
        for key in RANGE_PAIRS:
            df = frames[key]
            ar = df['a_rr'].to_numpy(float)
            q1, q2 = np.quantile(ar, [1 / 3, 2 / 3])
            terc = np.where(ar < q1, 0, np.where(ar < q2, 1, 2))
            bounds = ((0.0, q1), (q1, q2), (q2, float('inf')))
            outcomes = {'b_rr_ge_1': df['b_rr'].to_numpy(float) >= 1.0,
                        'b_consolidation': df['b_state'].to_numpy() == 'consolidation',
                        'b_trend_any': np.isin(df['b_state'].to_numpy(), TRENDS),
                        'b_two_way': df['b_state'].to_numpy() == 'two_way'}
            half = df['half'].to_numpy()
            for m, y in outcomes.items():
                for ti, name in enumerate(('low', 'mid', 'high')):
                    sel = terc == ti
                    r = {'variant': v, 'pair': key, 'measure': m, 'a_tercile': name,
                         'a_rr_from': bounds[ti][0], 'a_rr_to': bounds[ti][1]}
                    r |= _rate_row(y, sel, np.full(len(y), y.mean()))
                    for h, pre in ((1, 'half1_'), (2, 'half2_')):
                        hs = sel & (half == h)
                        r[pre + 'n_den'] = int(hs.sum())
                        r[pre + 'p'] = float(y[hs].mean()) if hs.any() else float('nan')
                        r[pre + 'base'] = float(y[half == h].mean())
                    rows.append(r)
    return pd.DataFrame(rows)


# ---------------------------------------------------------------------------
# State frequencies
# ---------------------------------------------------------------------------

def state_freq(tables: dict[str, pd.DataFrame]) -> pd.DataFrame:
    rows = []
    for v, t in tables.items():
        for s in sd.SESSIONS:
            x = t[t[f'{s}_state'] != '']
            groupings = [('all', 'all', x)] + [('half', PERIOD_LABEL['h%d' % h], g) for h, g in x.groupby('half')]
            groupings += [('year', str(y), g) for y, g in x.groupby('year')]
            groupings += [('dow', DOW_NAME[d], g) for d, g in x.groupby('dow')]
            for gb, gname, g in groupings:
                st = g[f'{s}_state'].to_numpy()
                for state in COND:
                    k = int(np.isin(st, GROUPS[state]).sum())
                    lo, hi = su.wilson(k, len(st))
                    rows.append({'variant': v, 'session': s, 'group_by': gb, 'group': gname,
                                 'state': state, 'n_sessions': len(st), 'n': k, 'p': k / len(st),
                                 'lo': float(lo), 'hi': float(hi)})
    return pd.DataFrame(rows)


def rr_er_summary(tables: dict[str, pd.DataFrame]) -> pd.DataFrame:
    rows = []
    for v, t in tables.items():
        for s in sd.SESSIONS:
            x = t[t[f'{s}_state'] != '']
            for m in ('er', 'rr', 'range'):
                q = x[f'{s}_{m}'].quantile([0.1, 0.25, 0.5, 0.75, 0.9]).to_numpy()
                rows.append({'variant': v, 'session': s, 'measure': m, 'n': len(x),
                             'q10': q[0], 'q25': q[1], 'median': q[2], 'q75': q[3], 'q90': q[4],
                             'mean': float(x[f'{s}_{m}'].mean())})
    return pd.DataFrame(rows)


# ---------------------------------------------------------------------------
# Everything
# ---------------------------------------------------------------------------

def run(verbose: bool = True) -> tuple[dict, dict[str, pd.DataFrame], dict[str, pd.DataFrame]]:
    """Returns (results, csv_tables, session_tables)."""
    log = print if verbose else (lambda *a, **k: None)
    m1, tables = sd.build_all()
    log(f'  session tables: {len(tables["default"])} trading days')
    pf = {v: {pr['pair']: pair_frame(t, pr) for pr in PAIRS} for v, t in tables.items()}
    tf = {v: triple_frame(t) for v, t in tables.items()}

    cond = _attach_core(conditional(pf), ['pair'] + _KEY)
    comb = _attach_core(combined(tf), ['pair', 'grid'] + _KEY)
    # Benjamini-Hochberg over every default-variant, full-sample cell reported (pair tables plus
    # the 4-state (Asia, London) grid); the consistency flag is the lead's replication rule.
    fam_c = cond['variant'] == 'default'
    fam_k = (comb['variant'] == 'default') & (comb['grid'] == '4state')
    q = su.bh_qvalues(np.r_[cond.loc[fam_c, 'p_cell'].to_numpy(), comb.loc[fam_k, 'p_cell'].to_numpy()])
    cond['q_bh'] = np.nan
    comb['q_bh'] = np.nan
    cond.loc[fam_c, 'q_bh'] = q[:fam_c.sum()]
    comb.loc[fam_k, 'q_bh'] = q[fam_c.sum():]
    cond['consistent'] = np.where(fam_c, consistent_flag(cond), False)
    comb['consistent'] = np.where(comb['variant'] == 'default', consistent_flag(comb), False)
    log(f'  conditional cells: {len(cond)} (+{len(comb)} combined), consistent: '
        f'{int(cond["consistent"].sum())} + {int(comb["consistent"].sum())}')
    log(f'  chance calibration ({N_CALIBRATION_SHIFTS} circular shifts) ...')
    calib = chance_calibration(tables)
    n_pred = int((cond['consistent'] & (cond['kind'] == 'predictive')).sum())
    if n_pred != calib['observed_consistent']:
        raise RuntimeError(f'calibration count {calib["observed_consistent"]} != table count {n_pred}')
    log(f'    observed {calib["observed_consistent"]} consistent predictive cells; '
        f'chance mean {calib["null_mean"]:.1f}, 95th pct {calib["null_p95"]:.0f}')

    by_year = conditional_by(pf['default'], 'year')
    by_dow = conditional_by(pf['default'], 'dow')
    dow_het = dow_heterogeneity(pf['default'])
    log('  chi-square tests (permutation + circular shift) ...')
    chi = chi2_tests(pf, tf)
    dirn = direction(pf, tf)
    lv = levels(m1, pf)
    rc = range_corr(pf)
    rt = range_tercile(pf)
    sf = state_freq(tables)
    summ = rr_er_summary(tables)

    t = tables['default']
    partial = sd.engine.partial_last_session(m1)
    data = {
        'source': 'engine.load_m1(): Dukascopy XAU/USD BID 1m bars, backtester/public/data/GOLD_DUKA',
        'first_day': t['date'].iloc[0], 'last_day': t['date'].iloc[-1], 'n_trading_days': int(len(t)),
        'dropped_partial_last_day': (pd.Timestamp(int(partial) * 86400, unit='s').strftime('%Y-%m-%d')
                                     if partial is not None else None),
        'n_mismatch_days': int(t['mismatch'].sum()),
        'n_ny_short_days': int(t['ny_short'].sum()),
        'ny_short_dates': t.loc[t['ny_short'] == 1, 'date'].tolist(),
        'n_days_with_state': {v: {s: int((tb[f'{s}_state'] != '').sum()) for s in sd.SESSIONS} for v, tb in tables.items()},
        'n_pair_days': {v: {k: int(len(df)) for k, df in fr.items()} | {COMBINED['pair']: int(len(tf[v]))}
                        for v, fr in pf.items()},
    }
    definitions = {
        'time_zone': 'Europe/London (GMT/BST); all clock times below are London time',
        'trading_day': 'engine sess_ny: the gold session closing 17:00 New York (22:00 London; 21:00 in the '
                       'US/UK DST-mismatch weeks, when it also opens at 22:00 instead of 23:00 London)',
        'variants': {v: {'label': sd.VARIANT_LABEL[v],
                         'windows_london_min': {s: list(w) for s, w in sd.VARIANTS[v].items()}}
                     for v in sd.VARIANTS},
        'measures': {'range': 'high - low of the session\'s own 1m bars',
                     'er': '|close - open| / range',
                     'rr': 'range / median range of the same session over the previous 20 usable trading days '
                           '(past only; sessions without 20 prior usable sessions get no state)'},
        'states': {'trend_up': f'ER >= {sd.TREND_ER}, close > open, RR >= {sd.TREND_RR}',
                   'trend_down': f'ER >= {sd.TREND_ER}, close < open, RR >= {sd.TREND_RR}',
                   'consolidation': f'RR < {sd.CONS_RR} and ER < {sd.CONS_ER}',
                   'two_way': f'RR >= {sd.TWO_WAY_RR} and ER < {sd.TWO_WAY_ER}',
                   'mixed': 'everything else',
                   'trend_any': 'trend_up or trend_down (a derived group, not a sixth state)'},
        'usable_session': f'>= {sd.MIN_COVERAGE:.0%} of the expected 1m bars; US-holiday early closes '
                          '(ny_short) are removed from New York in both variants',
        'halves': {'h1': PERIOD_LABEL['h1'], 'h2': PERIOD_LABEL['h2'],
                   'note': "year/half/weekday are those of session A's day (for next-day pairs, the NY day)"},
        'consistent_rule': CONSISTENT | {
            'text': 'n_condition >= 100 and lift >= 1.2 (or <= 0.8) on the full sample, and lift >= 1.1 (or <= 0.9) '
                    'in 2020-22, in 2023-26 and in the core-hours variant'},
        'tests': {'chi2': 'chi-square test of independence on the 5x5 state table; p_perm = label permutation '
                          f'({N_PERM:,} draws), p_shift = circular shifts of the outcome series by >= 30 days '
                          '(keeps volatility clustering), p_asym = chi-square distribution',
                  'cell': 'z = Haberman adjusted residual of the cell, p_cell two-sided; q_bh = Benjamini-Hochberg '
                          'over all default-variant cells of the pair tables and the 4-state combined grid',
                  'calibration': 'the consistent rule re-applied after circularly shifting session B by '
                                 f'{N_CALIBRATION_SHIFTS} random offsets (>= 30 days): how many cells it flags '
                                 'when A and B are unrelated'},
        'levels_geometry': 'geo_expected = the rate expected from where B opens relative to A\'s high / low / '
                           'close alone (distances in units of B\'s usual range; days binned into 20 quantile '
                           'bins, 6 x 6 for two-sided measures); geo_lift = p / geo_expected',
    }
    results = {
        'README': README,
        'definitions': definitions,
        'data': data,
        'states': STATES,
        'condition_groups': COND,
        'pairs': [dict(p) for p in PAIRS] + [dict(COMBINED)],
        'state_freq': _records(sf),
        'measure_quantiles': _records(summ),
        'chi2': _records(chi),
        'calibration': calib,
        'conditional': _records(cond),
        'combined': _records(comb),
        'conditional_by_year': _records(by_year),
        'conditional_by_dow': _records(by_dow),
        'dow_heterogeneity': _records(dow_het),
        'direction': _records(dirn),
        'levels': _records(lv),
        'range_corr': _records(rc),
        'range_tercile': _records(rt),
    }
    csvs = {'conditional': cond, 'combined': comb, 'conditional_by_year': by_year,
            'conditional_by_dow': by_dow, 'dow_heterogeneity': dow_het, 'chi2': chi, 'direction': dirn,
            'levels': lv, 'range_corr': rc, 'range_tercile': rt, 'state_freq': sf,
            'measure_quantiles': summ}
    return results, csvs, tables


_COUNT_KEY = re.compile(r'(^|_)n($|_)')     # n, n_condition, half1_n, core_n_den, n_sessions, ...


def _records(df: pd.DataFrame) -> list[dict]:
    out = []
    for r in df.to_dict('records'):
        rr = {}
        for k, x in r.items():
            if isinstance(x, (np.floating, float)):
                if not np.isfinite(x):
                    x = None
                elif _COUNT_KEY.search(k) and float(x).is_integer():
                    x = int(x)          # counts that became floats in a merge
                else:
                    x = round(float(x), 5)
            elif isinstance(x, (np.integer,)):
                x = int(x)
            elif isinstance(x, (np.bool_,)):
                x = bool(x)
            rr[k] = x
        out.append(rr)
    return out


README = {
    'about': 'Gold (XAU/USD) session relationships: Asia / London / New York, London time. Every list below is '
             'an array of flat records; numbers are proportions (0-1) unless stated. null = not computable.',
    'regenerate': 'python gold_sessions/build.py (from backtester/research)',
    'sections': {
        'definitions': 'windows, measures, state rules, usable-session rule, halves, consistent rule, tests',
        'data': 'date span, dropped days, sample sizes per session and per pair',
        'pairs': 'pair keys: pair, a (condition session), b (outcome session), lag (0 same day, 1 next trading '
                 'day), kind (predictive = A finishes before B starts; descriptive = B happened before A)',
        'state_freq': '{variant, session, group_by (all|half|year|dow), group, state, n_sessions, n, p, lo, hi}',
        'measure_quantiles': '{variant, session, measure (er|rr|range), n, q10, q25, median, q75, q90, mean}',
        'chi2': '{variant, pair, grid, period (all|h1|h2), n, rows, cols, df, chi2, cramers_v, p_asym, p_perm, '
                'n_perm, p_shift, n_shift}; grid 5x5 = session A state x session B state; for asia_london_to_ny '
                'the rows are (Asia, London) combos with n >= 40 on the 5-state or 4-state grid',
        'calibration': '{n_shifts, n_cells_tested, observed_consistent, observed_by_pair, null_mean, null_median, '
                       'null_p95, null_max, p_value, expected_false_share}: consistent cells among the 5 predictive '
                       'pair tables, real vs sessions made unrelated by circular shifts',
        'conditional': 'P(B state | A state). {variant, pair, kind, condition_state, outcome_state, n_condition, '
                       'n, p, lo, hi (95% Wilson), base (P(B state) over the same days), lift (= p / base), '
                       'n_outcome, n_total, z, p_cell, half1_* / half2_* (same for 2020-22 / 2023-26), core_* '
                       '(the same cell in the core-hours variant; default rows only), q_bh, consistent}. '
                       'condition_state / outcome_state include trend_any (= trend_up or trend_down). Lift is '
                       'symmetric: the descriptive pairs are the predictive asia_to_ny / london_to_ny tables '
                       'read from the NY side',
        'combined': 'P(NY state | Asia state, London state), combos with n >= 40 (default variant; core rows '
                    'keep every combo so they can be looked up). Extra keys: grid (5state | 4state, where '
                    'trend_up/trend_down are merged into trend_any), condition_asia, condition_london; '
                    'condition_state = "asia|london"',
        'conditional_by_year': 'default variant, {pair, year, condition_state, outcome_state, n_condition, n, p, '
                               'lo, hi, base_group (base rate in that year), lift_group, base_all}',
        'conditional_by_dow': 'as conditional_by_year with dow (Mon..Fri of session A\'s day; for ny_to_next_* '
                              'Fri means Friday NY -> Monday)',
        'dow_heterogeneity': 'chi-square (df 4) of whether P(outcome | condition) differs across weekdays; '
                             'condition "all" = the outcome\'s own weekday pattern',
        'direction': '{variant, pair, subgroup, period, measure, a_dir, n_den, n_num, p, lo, hi, base, lift}. '
                     'measures: b_trend_same / b_trend_opposite = P(B trends with / against A | A trended, '
                     'direction a_dir); continuation_if_both_trend = share of same-direction among days both '
                     'trended; b_two_way_extends_first = when A trended and B was two-way, P(B made its extreme '
                     'in A\'s direction first, i.e. pushed on and then reversed); b_trend_with_a_late_swing / '
                     'b_trend_against_a_late_swing / continuation_of_a_late_swing_if_b_trends = when A was '
                     'two-way, direction of B\'s trend vs A\'s late swing (high first -> late swing down, low '
                     'first -> up); a_dir late_up/late_down/any. base = the same rate expected if B were '
                     'independent of A (from B\'s own up/down frequencies). asia_london_to_ny rows: A = London, '
                     'subgroup = what Asia did relative to London\'s trend',
        'levels': '{variant, pair, condition_state (A state or all), measure, n_den, n_num, p, lo, hi, base, '
                  'lift, geo_expected, geo_lift, half1_*, half2_*, core_* (default rows)}. base = rate on all '
                  'days; geo_expected = rate expected from the distance between B\'s open and A\'s levels '
                  '(definitions.levels_geometry). pair asia_to_london = London vs Asia\'s '
                  'range, london_to_ny = NY vs London, asia_to_ny = NY vs Asia. measures: above_high (B high > '
                  'A high), below_low, both, neither, close_above_close (B close > A close), close_above_high, '
                  'close_below_low, high_first_if_both (of days B broke both sides, A\'s high went first); for '
                  'trend conditions also break_with_trend / break_against_trend / close_with_trend / '
                  'close_beyond_extreme_with_trend / with_trend_side_first_if_both, direction-adjusted',
        'range_corr': '{variant, pair, period, n, pearson_log_rr (lo, hi: Fisher 95%), spearman}',
        'range_tercile': '{variant, pair, measure (b_rr_ge_1 | b_consolidation | b_trend_any | b_two_way), '
                         'a_tercile (low|mid|high of A\'s RR), a_rr_from, a_rr_to, n_den, n_num, p, lo, hi, '
                         'base, lift, half1_n_den, half1_p, half1_base, half2_*}',
    },
}
