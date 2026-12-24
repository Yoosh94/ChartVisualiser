"""
Self-checks for engine.py against deliberately naive re-implementations (plain loops on real,
un-mirrored prices). Run: python verify_engine.py
"""
import numpy as np
import pandas as pd

import engine as E


def naive_ema(x, n):
    out = np.full(len(x), np.nan)
    out[n - 1] = x[:n].mean()
    a = 2 / (n + 1)
    for i in range(n, len(x)):
        out[i] = a * x[i] + (1 - a) * out[i - 1]
    return out


def naive_fills(b, m1, mode, direction, bar_limit):
    """Straight-line version of the setup/fill rules, both directions on real prices."""
    o, h, l, c, e = b['o'], b['h'], b['l'], b['c'], b['ema']
    sess = b['sess_ny']
    fills = []
    armed = False
    arm = -1
    pend = None                      # dict(entry, inval, sig, first, arm)
    d = direction
    for i in range(bar_limit):
        if np.isnan(e[i]):
            continue
        if pend is not None:
            for k in range(b['i0'][i], b['i1'][i]):
                if (d == 1 and m1['h'][k] > pend['entry']) or (d == -1 and m1['l'][k] < pend['entry']):
                    px = max(pend['entry'], m1['o'][k]) if d == 1 else min(pend['entry'], m1['o'][k])
                    fills.append((k, px, pend['sig'], pend['arm']))
                    pend = None
                    break
                if mode == 'fixed' and ((d == 1 and m1['l'][k] <= pend['inval']) or
                                        (d == -1 and m1['h'][k] >= pend['inval'])):
                    pend = None
                    break
        wrong_side = c[i] < e[i] if d == 1 else c[i] > e[i]
        right_side = c[i] > e[i] if d == 1 else c[i] < e[i]
        counter = c[i] < o[i] if d == 1 else c[i] > o[i]     # pullback candle
        last = i == len(c) - 1 or sess[i + 1] != sess[i]
        if wrong_side:
            pend, armed, arm = None, True, i
            continue
        if pend is not None:
            if mode == 'next':
                pend = None
            elif mode == 'trail' and counter:
                pend['entry'] = h[i] if d == 1 else l[i]
                pend['sig'] = i
            if pend is not None and last:
                pend = None
        if armed and pend is None and counter and right_side:
            armed = False
            if not last:
                pend = {'entry': h[i] if d == 1 else l[i], 'inval': l[i] if d == 1 else h[i],
                        'sig': i, 'arm': arm}
    return fills


def naive_outcome(m1, k0, px, stop, d, horizon_min=None):
    """MFE (R) before the stop and the stop bar, walking 1m bars one at a time."""
    k_end = m1['sess_end_idx'][k0]
    risk = (px - stop) * d
    t0 = m1['ts'][k0]
    best = 0.0
    for k in range(k0, k_end + 1):
        if horizon_min is not None and m1['ts'][k] >= t0 + horizon_min * 60:
            return best / risk, None
        hit = m1['l'][k] <= stop if d == 1 else m1['h'][k] >= stop
        if hit:
            return best / risk, k
        fav = (m1['h'][k] - px) if d == 1 else (px - m1['l'][k])
        best = max(best, fav)
    return best / risk, None


def main():
    m1 = E.load_m1()
    b = E.make_bars(m1, 3)
    b['ema'] = E.ema(b['c'], 10)
    problems = 0

    # 1) EMA identical to the naive recursion
    ref = naive_ema(b['c'][:20000], 10)
    diff = np.nanmax(np.abs(ref - b['ema'][:20000]))
    print(f'EMA max abs diff vs naive: {diff:.2e}')
    problems += diff > 1e-8

    # 2) Bars: every 3m bar's OHLC matches a groupby of the 1m bars
    s = pd.Series(m1['ts'][:50000] // 180)
    g = pd.DataFrame({'h': m1['h'][:50000], 'l': m1['l'][:50000]}).groupby(s.values)
    nb = len(g)
    ok_h = np.allclose(g['h'].max().to_numpy(), b['h'][:nb])
    ok_l = np.allclose(g['l'].min().to_numpy(), b['l'][:nb])
    print(f'3m highs/lows match 1m groupby: {ok_h and ok_l}')
    problems += not (ok_h and ok_l)

    # 3) Fills identical to the naive implementation (first ~60k 3m bars, ~9 months)
    trades, outcomes = E.load_universe(3, 10)
    limit = 60000
    cutoff_ts = b['ts'][limit]
    for mode in E.MODES:
        for d in (1, -1):
            nv = naive_fills(b, m1, mode, d, limit)
            eng = trades[(trades['mode'] == mode) & (trades['dir'] == d) & (trades['fill_ts'] < cutoff_ts)]
            nv = [f for f in nv if m1['ts'][f[0]] < cutoff_ts]
            a = np.array([f[0] for f in nv])
            bk = eng['fill_k'].to_numpy()
            same_k = len(a) == len(bk) and np.array_equal(np.sort(a), np.sort(bk))
            px_ok = same_k and np.allclose(np.array([f[1] for f in nv]),
                                           eng.sort_values('fill_k')['fill_px'].to_numpy())
            print(f'fills {mode:5s} {"L" if d == 1 else "S"}: naive {len(a):5d} engine {len(bk):5d} '
                  f'identical={same_k} prices={px_ok}')
            problems += not (same_k and px_ok)

    # 4) Outcomes identical to the naive walk for a random sample of trades and stop types
    rng = np.random.default_rng(7)
    sample = trades.sample(600, random_state=7)
    oc = outcomes.set_index(['trade_id', 'stop_type'])
    bad = 0
    for _, t in sample.iterrows():
        st = rng.choice(E.STOP_TYPES)
        row = oc.loc[(t['trade_id'], st)]
        if not np.isfinite(row['risk']):
            continue
        mfe, sk = naive_outcome(m1, t['fill_k'], t['fill_px'], row['stop_px'], t['dir'])
        mfe60, _ = naive_outcome(m1, t['fill_k'], t['fill_px'], row['stop_px'], t['dir'], 60)
        stopped = sk is not None
        t_stop = (m1['ts'][sk] - m1['ts'][t['fill_k']]) / 60 if stopped else np.nan
        exp = [min(mfe, 20), min(mfe60, 20), float(stopped)]
        got = [row['mfe_eod'], row['mfe_60'], row['stopped_eod']]
        close = np.allclose(exp, got, atol=1e-4) and (
            (np.isnan(t_stop) and np.isnan(row['t_stop'])) or abs(t_stop - row['t_stop']) < 1e-6)
        if not close:
            bad += 1
            if bad <= 5:
                print('  MISMATCH', t['trade_id'], st, 'naive', exp, t_stop, 'engine', got, row['t_stop'])
    print(f'outcomes: {len(sample)} sampled, {bad} mismatches')
    problems += bad > 0

    print('\nALL CHECKS PASSED' if problems == 0 else f'\n{problems} CHECK(S) FAILED')


if __name__ == '__main__':
    main()
