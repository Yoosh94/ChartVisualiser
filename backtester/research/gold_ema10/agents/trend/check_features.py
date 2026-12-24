"""
Independent re-derivation of features/trend.pkl for a random sample of trades, using a pandas
resample for the HTF bars, a naive EMA/ATR recursion and plain per-trade loops over timestamps.
Run: python agents/trend/check_features.py   (prints mismatches; exit code 1 if any)
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import engine as E  # noqa: E402
import build_features as B  # noqa: E402


def naive_ema(x, n):
    out = np.full(len(x), np.nan)
    if len(x) < n:
        return out
    out[n - 1] = x[:n].mean()
    a = 2 / (n + 1)
    for i in range(n, len(x)):
        out[i] = a * x[i] + (1 - a) * out[i - 1]
    return out


def naive_atr(h, l, c, n=14):
    tr = np.empty(len(c))
    tr[0] = h[0] - l[0]
    for i in range(1, len(c)):
        tr[i] = max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1]))
    out = np.full(len(c), np.nan)
    out[n - 1] = tr[:n].mean()
    for i in range(n, len(c)):
        out[i] = (out[i - 1] * (n - 1) + tr[i]) / n
    return out


def resample(m1, tf):
    df = pd.DataFrame({'o': m1['o'], 'h': m1['h'], 'l': m1['l'], 'c': m1['c']},
                      index=pd.to_datetime(m1['ts'], unit='s'))
    g = df.resample(f'{tf}min', label='left', closed='left')
    r = pd.DataFrame({'o': g['o'].first(), 'h': g['h'].max(), 'l': g['l'].min(), 'c': g['c'].last()}).dropna()
    r['open_ts'] = ((r.index - pd.Timestamp('1970-01-01')) // pd.Timedelta(seconds=1)).astype(np.int64)
    return r.reset_index(drop=True)


def main():
    m1 = E.load_m1()
    trades, _ = E.load_universe(3, 10)
    feats = pd.read_pickle(B.OUT_PATH)
    b3 = resample(m1, 3)
    rng = np.random.default_rng(11)
    sample = trades.iloc[rng.choice(len(trades), 400, replace=False)]
    bad = 0
    for tf in B.HTFS:
        H = resample(m1, tf)
        c, h, l = H['c'].to_numpy(), H['h'].to_numpy(), H['l'].to_numpy()
        e9, e21, e50 = naive_ema(c, 9), naive_ema(c, 21), naive_ema(c, 50)
        a = naive_atr(h, l, c)
        close_ts = H['open_ts'].to_numpy() + tf * 60
        pk = B.PIVOT_K
        p = f'trend_{tf}'
        for _, t in sample.iterrows():
            f = feats.loc[t['trade_id']]
            sig_close = t['sig_ts'] + 180
            J = int(np.flatnonzero(close_ts <= sig_close)[-1])
            d = t['dir']
            exp = {}
            exp['stack'] = int(np.sign(e9[J] - e21[J])) if np.isfinite(e21[J]) else 0
            sv = (e21[J] - e21[J - 3]) / a[J]
            exp['slope'] = 1 if sv > B.SLOPE_DEADZONE else (-1 if sv < -B.SLOPE_DEADZONE else 0)
            exp['ema50'] = int(np.sign(c[J] - e50[J])) if np.isfinite(e50[J]) else 0
            # swings: plain scan of bars confirmed by J (bar p needs p + k <= J)
            highs, lows = [], []                 # newest first
            q = J - pk
            while q >= pk and (len(highs) < 2 or len(lows) < 2):
                if all(h[q] >= h[q - s] for s in range(1, pk + 1)) and all(h[q] > h[q + s] for s in range(1, pk + 1)):
                    highs.append(q)
                if all(l[q] <= l[q - s] for s in range(1, pk + 1)) and all(l[q] < l[q + s] for s in range(1, pk + 1)):
                    lows.append(q)
                q -= 1
            hh, lh = h[highs[0]] > h[highs[1]], h[highs[0]] < h[highs[1]]
            hl, ll = l[lows[0]] > l[lows[1]], l[lows[0]] < l[lows[1]]
            exp['structure'] = 1 if (hh and hl) else (-1 if (lh and ll) else 0)
            exp['strong'] = exp['stack'] if exp['stack'] == exp['slope'] else 0
            for name, v in exp.items():
                al = 'with' if v == d else ('against' if v == -d else 'neutral')
                if f[f'{p}_{name}'] != v or f[f'{p}_{name}_align'] != al:
                    bad += 1
                    print('MISMATCH', tf, name, t['trade_id'], 'naive', v, al, 'got', f[f'{p}_{name}'], f[f'{p}_{name}_align'])
            # pullback, L=20: loop over 3m bars of the window, EMAs of the HTF bar complete at each bar's open
            for L, sfx in ((20, ''), (10, '_L10'), (40, '_L40')):
                w0 = max(t['arm'] - L, 0)
                m9 = m21 = np.inf
                first_touch = None
                side_before = False
                for j in range(w0, t['sig'] + 1):
                    ts_j = b3['open_ts'].iat[j]
                    Jo = J
                    while close_ts[Jo] > ts_j:       # walk back to the HTF bar complete at the 3m open
                        Jo -= 1
                    x = b3['l'].iat[j] if d == 1 else b3['h'].iat[j]
                    d9 = d * (x - e9[Jo]) / a[Jo]
                    d21 = d * (x - e21[Jo]) / a[Jo]
                    m9, m21 = min(m9, d9), min(m21, d21)
                    if first_touch is None and d9 <= B.PB_TOL:
                        first_touch = j
                    if first_touch is None and d * (b3['c'].iat[j] - e9[Jo]) / a[Jo] > B.PB_TOL:
                        side_before = True
                win_open = b3['open_ts'].iat[w0]
                inside = np.flatnonzero((close_ts > win_open) & (close_ts <= sig_close))
                beyond = any(d * (c[q] - e21[q]) < 0 for q in inside)
                t9, t21 = m9 <= B.PB_TOL, m21 <= B.PB_TOL
                depth = 'beyond21' if beyond else ('ema21' if t21 else ('ema9' if t9 else 'none'))
                pb9 = t9 and not beyond
                fresh = pb9 and first_touch is not None and side_before
                got = (f[f'{p}_pb_depth{sfx}'], bool(f[f'{p}_pb9{sfx}']), bool(f[f'{p}_pb9_fresh{sfx}']),
                       float(f[f'{p}_pb_min9_atr{sfx}']))
                ok = got[0] == depth and got[1] == pb9 and got[2] == fresh and abs(got[3] - m9) < 1e-4
                if not ok:
                    bad += 1
                    print('MISMATCH pb', tf, L, t['trade_id'], 'naive', depth, pb9, fresh, m9, 'got', got)
        print(f'{tf}m checked {len(sample)} trades, cumulative mismatches {bad}')
    print('ALL FEATURE CHECKS PASSED' if bad == 0 else f'{bad} MISMATCHES')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
