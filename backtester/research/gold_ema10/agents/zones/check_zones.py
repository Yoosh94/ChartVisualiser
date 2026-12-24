"""
Self-checks for the zones agent against deliberately naive re-implementations: plain loops on
real (un-mirrored) prices, using timestamps instead of 1m row numbers.

  python agents/zones/check_zones.py        (run build_features.py first)
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import zonelib as Z

E = Z.E
BAR_LIMIT = 12000          # HTF bars re-derived by the naive zone builders


def naive_zones(b, atr, defn, limit):
    """(side, bar_def0, bar_create, top, bottom) with plain loops, both sides on real prices."""
    o, h, l, c = b['o'], b['h'], b['l'], b['c']
    out = []
    if defn == 'pivot':
        for p in range(2, limit - 2):
            if all(l[p] <= l[p - d] for d in (1, 2)) and all(l[p] < l[p + d] for d in (1, 2)):
                out.append((1, p, p + 2, h[p], l[p]))
            if all(h[p] >= h[p - d] for d in (1, 2)) and all(h[p] > h[p + d] for d in (1, 2)):
                out.append((-1, p, p + 2, h[p], l[p]))
    elif defn == 'base':
        def small(j):
            rng = h[j] - l[j]
            return abs(c[j] - o[j]) <= 0.5 * rng and rng <= 1.0 * atr[j - 1]
        for i in range(2, limit):
            rng = h[i] - l[i]
            strong = rng >= 1.5 * atr[i - 1] and abs(c[i] - o[i]) >= 0.6 * rng
            if not strong or not small(i - 1):
                continue
            base = [j for j in range(i - 1, max(i - 4, 0), -1)]
            nb = 0
            for j in base:
                if j >= 1 and small(j):
                    nb += 1
                else:
                    break
            js = list(range(i - nb, i))
            top, bot = max(h[j] for j in js), min(l[j] for j in js)
            if c[i] > o[i] and c[i] > top:
                out.append((1, i - nb, i, top, bot))
            if c[i] < o[i] and c[i] < bot:
                out.append((-1, i - nb, i, top, bot))
    elif defn == 'ob':
        for side in (1, -1):
            hi = h if side == 1 else -l          # swing highs for demand, swing lows for supply
            cl = c if side == 1 else -c
            lo = l if side == 1 else -h
            bear = (c < o) if side == 1 else (c > o)
            piv = [p for p in range(2, limit - 2)
                   if all(hi[p] >= hi[p - d] for d in (1, 2)) and all(hi[p] > hi[p + d] for d in (1, 2))]
            for n_, p in enumerate(piv):
                last = piv[n_ + 1] + 2 if n_ + 1 < len(piv) else limit - 1
                for i in range(p + 3, min(last, limit - 1) + 1):
                    if cl[i] > hi[p]:
                        seg = list(range(p + 1, i + 1))
                        mn = min(lo[j] for j in seg)
                        js = max(j for j in seg if lo[j] == mn)
                        js = min(js, i - 1)
                        cands = [j for j in range(p + 1, js + 1) if bear[j]]
                        if cands:
                            j = cands[-1]
                            out.append((side, j, i, h[j], l[j]))
                        break
    return out


def naive_kill(b, side, bar_create, top, bot):
    for g in range(bar_create + 1, len(b['c'])):
        if (side == 1 and b['c'][g] < bot) or (side == -1 and b['c'][g] > top):
            return g
    return -1


def main():
    m1 = E.load_m1()
    b3 = E.make_bars(m1, 3)
    problems = 0

    # 1) zone lists: definitions and kills
    htf = {tf: E.make_bars(m1, tf) for tf in Z.TFS}
    zones = {(d, tf): pd.read_pickle(Z.HERE / f'zones_{d}_{tf}.pkl') for d in Z.DEFS for tf in Z.TFS}
    for (defn, tf), zl in zones.items():
        b = htf[tf]
        a = E.atr(b, 14)
        nv = naive_zones(b, a, defn, BAR_LIMIT)
        mine = zl[(zl['bar_create'] < BAR_LIMIT - 2)]
        nv = [z for z in nv if z[2] < BAR_LIMIT - 2]
        k_mine = set(zip(mine['side'], mine['bar_def0'], mine['bar_create'],
                         mine['top'].round(6), mine['bottom'].round(6)))
        k_nv = set((s, j, i, round(t, 6), round(bo, 6)) for s, j, i, t, bo in nv)
        same = k_mine == k_nv
        sample = mine.sample(min(300, len(mine)), random_state=1)
        kill_bad = sum(naive_kill(b, r.side, r.bar_create, r.top, r.bottom) != r.bar_kill
                       for r in sample.itertuples())
        print(f'zones {defn:5s} {tf}m: builder {len(k_mine):5d} naive {len(k_nv):5d} identical={same} '
              f'| kill mismatches {kill_bad}/{len(sample)}')
        problems += (not same) + (kill_bad > 0)

    # 2) touches, primary zone, visit number and room for a random sample of trades
    trades, _ = E.load_universe(3, 10)
    feat = pd.read_pickle(Z.ROOT / 'features' / 'zones.pkl')
    atr3 = E.atr(b3, 14)
    rng = np.random.default_rng(3)
    sample = trades.iloc[rng.choice(len(trades), 400, replace=False)]
    bad = {'flag': 0, 'prim': 0, 'n': 0, 'visit': 0, 'room': 0}
    lb = Z.DEFAULT_LB
    for t in sample.itertuples():
        d, s, arm = t.dir, t.sig, t.arm
        ts3 = b3['ts']
        sig_open, sig_close = ts3[s], ts3[s] + 180
        f = feat.loc[t.trade_id]
        entry = b3['h'][s] if d == 1 else b3['l'][s]
        risk = (entry - (b3['l'][s] - 0.1 * atr3[s])) if d == 1 else ((b3['h'][s] + 0.1 * atr3[s]) - entry)
        best_room = np.inf
        w0 = max(arm - lb, 0)
        for (defn, tf), zl in zones.items():
            p = f'zone_{defn}_{tf}'
            touched = []
            alive = ((zl['side'] == d) & (zl['created_ts'] <= sig_open)
                     & ((zl['bar_kill'] < 0) | (zl['killed_ts'] > sig_open)))
            near = (zl['top'] >= b3['l'][w0:s + 1].min()) if d == 1 else (zl['bottom'] <= b3['h'][w0:s + 1].max())
            for z in zl[alive & near].itertuples():
                if (d == 1 and not b3['c'][s] > z.top) or (d == -1 and not b3['c'][s] < z.bottom):
                    continue
                js = [j for j in range(w0, s + 1) if ts3[j] >= z.created_ts and
                      ((d == 1 and b3['l'][j] <= z.top) or (d == -1 and b3['h'][j] >= z.bottom))]
                if js:
                    touched.append((z, js[-1]))
            flag = len(touched) > 0
            if flag != bool(f[p]):
                bad['flag'] += 1
                if bad['flag'] <= 3:
                    print('  FLAG MISMATCH', t.trade_id, p, flag, f[p])
                continue
            if flag:
                z, jl = (min(touched, key=lambda x: x[0].bottom) if d == 1
                         else max(touched, key=lambda x: x[0].top))
                bad['prim'] += int(z.zone_id != f[f'{p}_zone_id'])
                bad['n'] += int(len(touched) != f[f'{p}_n'])
                # visits on the zone's timeframe, walking bars one at a time
                bh = htf[tf]
                H = np.searchsorted(bh['ts'], ts3[jl], 'right') - 1
                visits, inside = 0, False
                for g in range(z.bar_create + 1, H + 1):
                    reach = bh['l'][g] <= z.top if d == 1 else bh['h'][g] >= z.bottom
                    if reach and not inside:
                        visits += 1
                    inside = reach
                if z.zone_id == f[f'{p}_zone_id'] and visits != f[f'{p}_touch_num']:
                    bad['visit'] += 1
            # room: nearest alive opposing zone with its far side beyond the entry
            room = np.inf
            opp = zl[(zl['side'] == -d) & (zl['created_ts'] <= sig_close)
                     & ((zl['bar_kill'] < 0) | (zl['killed_ts'] > sig_close))]
            for z in opp.itertuples():
                if d == 1 and z.top > entry:
                    room = min(room, max(z.bottom - entry, 0))
                if d == -1 and z.bottom < entry:
                    room = min(room, max(entry - z.top, 0))
            best_room = min(best_room, room)
            exp_r = min(room / risk, Z.ROOM_CAP)
            if abs(exp_r - f[f'{p}_room_R']) > 1e-6:
                bad['room'] += 1
                if bad['room'] <= 3:
                    print('  ROOM MISMATCH', t.trade_id, p, exp_r, f[f'{p}_room_R'])
        if abs(min(best_room / risk, Z.ROOM_CAP) - f['zone_room_R']) > 1e-6:
            bad['room'] += 1
    print(f'touches: {len(sample)} trades x 6 zone sets, mismatches {bad}')
    problems += sum(bad.values()) > 0
    print('\nALL CHECKS PASSED' if problems == 0 else f'\n{problems} CHECK(S) FAILED')


if __name__ == '__main__':
    main()
