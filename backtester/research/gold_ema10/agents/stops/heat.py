"""
Step 3: heat analysis. With a wide reference stop (3 x ATR14 from the fill) walk every trade's 1m path
to the end of its session and record, for targets of +x ATR, how much adverse excursion it took
before first reaching the target: in ATR from the fill (heat) and beyond the signal candle's
extreme (heatrel; negative = never traded beyond the candle's low / high).

Conventions (mirrored long space): a bar reaching the target counts its own low too (the engine's
conservative ordering); the fill bar uses its post-fill low under the path heuristic (a bullish
1m bar that opened below the entry printed its low before the fill); `cons` = the fill bar's full low.

  python agents/stops/heat.py
Writes reports/stops_heat_*.csv and caches per-trade measures in agents/stops/_cache/heat.pkl
(features/stops.pkl is assembled by build_features.py).
"""
import numpy as np
import pandas as pd

import common as C

XS_ATR = (0.5, 1.0, 1.5, 2.0, 3.0)
REF = 3.0


def walk(s: C.Side, l0):
    """Per-trade heat measures for Side s. l0: fill-bar low override (nan = own low)."""
    ts_all, h_all, l_all = s.mm['ts'], s.mm['h'], s.mm['l']
    end_idx = s.mm['sess_end_idx']
    xs = np.asarray(XS_ATR)
    N, X = len(s.pos), len(xs)
    reached = np.zeros((N, X), dtype=bool)
    heat = np.full((N, X), np.nan)
    heatrel = np.full((N, X), np.nan)
    t_x = np.full((N, X), np.nan)
    mfe = np.zeros(N)
    mae = np.zeros(N)
    maerel = np.zeros(N)
    stopped = np.zeros(N, dtype=bool)
    for t in range(N):
        k0 = int(s.fill_k[t])
        k1 = int(end_idx[k0]) + 1
        h = h_all[k0:k1]
        l = l_all[k0:k1]
        if np.isfinite(l0[t]):
            l = l.copy()
            l[0] = l0[t]
        n = k1 - k0
        ts = ts_all[k0:k1]
        cm = np.maximum.accumulate(h)
        lm = np.minimum.accumulate(l)
        Ep, a, cl = s.E[t], s.a[t], s.cl[t]
        sk = int(np.searchsorted(-lm, -(Ep - REF * a), side='left'))
        jx = np.searchsorted(cm, Ep + xs * a, side='left')
        r = jx < sk
        jc = np.minimum(jx, n - 1)
        reached[t] = r
        heat[t] = np.where(r, (Ep - lm[jc]) / a, np.nan)
        heatrel[t] = np.where(r, (cl - lm[jc]) / a, np.nan)
        t_x[t] = np.where(r, (ts[jc] - ts[0]) / 60.0, np.nan)
        stopped[t] = sk < n
        mfe[t] = (cm[sk - 1] - Ep) / a if sk > 0 else 0.0
        low_all = lm[min(sk, n - 1)]            # lowest low up to the ref stop bar (or eod)
        mae[t] = (Ep - low_all) / a
        maerel[t] = (cl - low_all) / a
    return dict(reached=reached, heat=heat, heatrel=heatrel, t_x=t_x, mfe=mfe, mae=mae, maerel=maerel,
                stopped=stopped)


def per_trade(ctx):
    tr = ctx.trades
    N = len(tr)
    mode = tr['mode'].to_numpy()
    cols = {}
    for tag in ('path', 'cons'):
        acc = None
        for d in (1, -1):
            s = C.Side(ctx, d)
            p = C.fill_bar_paths(s, mode[s.pos])
            l0 = np.where(p['low_first'], p['post_low'], np.nan) if tag == 'path' else np.full(len(s.pos), np.nan)
            w = walk(s, l0)
            if acc is None:
                acc = {k: np.full((N,) + v.shape[1:], np.nan) for k, v in w.items()}
            for k, v in w.items():
                acc[k][s.pos] = v
            if tag == 'path':
                for k in ('low_first', 'high_first', 'cancel'):
                    cols.setdefault(k, np.zeros(N, dtype=bool))[s.pos] = p[k]
                cols.setdefault('cl_dist_atr', np.full(N, np.nan))[s.pos] = (s.E - s.cl) / s.a
        for j, x in enumerate(XS_ATR):
            cols[f'{tag}_heat_{x:g}'] = np.where(acc['reached'][:, j] > 0, acc['heat'][:, j], np.nan)
            cols[f'{tag}_heatrel_{x:g}'] = np.where(acc['reached'][:, j] > 0, acc['heatrel'][:, j], np.nan)
            cols[f'{tag}_t_{x:g}'] = acc['t_x'][:, j]
        cols[f'{tag}_mfe'] = acc['mfe']
        cols[f'{tag}_mae'] = acc['mae']
        cols[f'{tag}_maerel'] = acc['maerel']
        cols[f'{tag}_stopped'] = acc['stopped'] > 0
    return pd.DataFrame(cols, index=tr['trade_id'].to_numpy())


def summarize(h: pd.DataFrame, tr: pd.DataFrame, tag: str, mask: np.ndarray, label: str):
    """Heat quantiles among +x ATR winners, and winner retention / win-loss rates per stop distance."""
    q = (0.25, 0.5, 0.75, 0.9)
    rows = []
    n_all = int(mask.sum())
    for x in (1.0, 2.0, 3.0):
        hx = h[f'{tag}_heat_{x:g}'].to_numpy()[mask]
        hr = h[f'{tag}_heatrel_{x:g}'].to_numpy()[mask]
        ok = np.isfinite(hx)
        row = {'set': label, 'target_atr': x, 'n_all': n_all, 'n_reached': int(ok.sum()),
               'share_reached': ok.mean()}
        for qq in q:
            row[f'heat_q{int(qq * 100)}'] = np.quantile(hx[ok], qq)
        for qq in q:
            row[f'heatrel_q{int(qq * 100)}'] = np.quantile(hr[ok], qq)
        for b in (0.0, 0.05, 0.10, 0.25, 0.50, 1.0):
            row[f'kept_candle_b{b:g}'] = np.mean(hr[ok] < b)
        for sd in (0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5):
            row[f'kept_atr{sd:g}'] = np.mean(hx[ok] < sd)
        t = h[f'{tag}_t_{x:g}'].to_numpy()[mask]
        row['t_med_min'] = float(np.nanmedian(t[ok]))
        rows.append(row)
    return rows


def win_loss(h, tag, mask, cl_dist):
    """P(+x ATR before the stop), P(stop first) and the random-walk ratio, per stop rule."""
    rows = []
    mae = h[f'{tag}_mae'].to_numpy()[mask]
    cd = cl_dist[mask]
    for x in (1.0, 2.0, 3.0):
        hx = h[f'{tag}_heat_{x:g}'].to_numpy()[mask]
        reached = np.isfinite(hx)
        specs = [('atr%g' % sd, sd * np.ones(len(hx))) for sd in (0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5)]
        specs += [('candle+%g' % b, cd + b) for b in (0.0, 0.05, 0.10, 0.25, 0.5, 1.0)]
        for name, dist in specs:
            # stop `dist` ATR below the fill: win if the target came first (heat < dist); loss if the
            # path to the target (or to eod / the 3-ATR ref stop) traded `dist` below the fill.
            # Stops wider than the ref stop can't be scored after it -> counted as open.
            win = reached & (hx < dist)
            loss = np.where(reached, hx >= dist, mae >= dist)
            res = win.sum() + loss.sum()
            rows.append({'target_atr': x, 'stop': name, 'med_dist_atr': float(np.median(dist)),
                         'p_win': win.mean(), 'p_loss': loss.mean(), 'p_open': 1 - win.mean() - loss.mean(),
                         'win_share': win.sum() / res if res else np.nan,
                         'rw_win_share': float(np.mean(dist / (dist + x))),
                         'exp_atr_resolved': float((win.sum() * x - (loss * dist).sum()) / len(hx))})
    return rows


def main():
    ctx = C.Ctx(with_outcomes=False)
    h = per_trade(ctx)
    C.CACHE.mkdir(parents=True, exist_ok=True)
    h.to_pickle(C.CACHE / 'heat.pkl')
    tr = ctx.trades
    lm = tr['lon_min'].to_numpy()
    base = (~tr['is_oos'].to_numpy()) & (lm >= C.FOCUS[0]) & (lm < C.FOCUS[1])
    mode = tr['mode'].to_numpy()
    cancel = h['cancel'].to_numpy()
    rows, wl = [], []
    for md in C.E.MODES:
        m = base & (mode == md)
        rows += summarize(h, tr, 'path', m & ~cancel, f'{md}/path')
        rows += summarize(h, tr, 'cons', m, f'{md}/cons')
        for r in win_loss(h, 'path', m & ~cancel, h['cl_dist_atr'].to_numpy()):
            r['mode'] = md
            wl.append(r)
    hq = pd.DataFrame(rows)
    hq.to_csv(C.REPORTS / 'stops_heat_quantiles.csv', index=False, float_format='%.4f')
    wl = pd.DataFrame(wl)
    wl.to_csv(C.REPORTS / 'stops_heat_winloss.csv', index=False, float_format='%.4f')
    pd.set_option('display.width', 250)
    pd.set_option('display.max_columns', 60)
    print(hq.round(3).to_string(index=False))
    print(wl[wl['mode'] == 'fixed'].round(3).to_string(index=False))


if __name__ == '__main__':
    main()
