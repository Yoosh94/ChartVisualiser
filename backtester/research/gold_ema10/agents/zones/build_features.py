"""
Regenerate everything the `zones` agent produces from the 1m data and the trade universe:

  agents/zones/zones_<def>_<tf>.pkl     zone lists (created/killed times, top, bottom, side, ...)
  features/zones.pkl                    per-trade zone context, indexed by trade_id (all trades)
  agents/zones/zone_stop_outcomes.pkl   outcomes with the stop beyond the touched zone's far edge

  python agents/zones/build_features.py

Column definitions and the lookahead argument are documented in reports/zones.md.
"""
from __future__ import annotations

import time

import numpy as np
import pandas as pd

import zonelib as Z

E = Z.E
KEYS = [(d, tf) for d in Z.DEFS for tf in Z.TFS]          # zone sets, index = key id
FEATURES_PATH = Z.ROOT / 'features' / 'zones.pkl'
STOP_OUTCOMES_PATH = Z.HERE / 'zone_stop_outcomes.pkl'
STOP_BUFFER_ATR = 0.10                                    # zone stop = far edge -/+ 0.10 x 3m ATR


def _long_space(top: np.ndarray, bot: np.ndarray, d: int) -> tuple[np.ndarray, np.ndarray]:
    """(T, B) of a real-price zone as seen by a trade of direction d (shorts are mirrored)."""
    return (top, bot) if d == 1 else (-bot, -top)


def side_features(d: int, trades_d: pd.DataFrame, zones: dict, b3: dict, htf: dict,
                  atr3: np.ndarray, keys=KEYS) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Zone features for all trades of one direction. Returns (per-trade features, primary zones).
    `zones` maps each (definition name, timeframe) in `keys` to its zone list."""
    l3 = b3['l'] if d == 1 else -b3['h']
    h3 = b3['h'] if d == 1 else -b3['l']
    c3 = d * b3['c']
    i0_3, i1_3 = b3['i0'], b3['i1']

    # same-side zones (demand for longs, supply for shorts) and opposing zones, long space
    same, opp = [], []
    for key, (defn, tf) in enumerate(keys):
        zl = zones[(defn, tf)]
        for want, bucket in ((d, same), (-d, opp)):
            z = zl[zl['side'] == want]
            T, B = _long_space(z['top'].to_numpy(), z['bottom'].to_numpy(), d)
            bucket.append(pd.DataFrame({
                'key': key, 'zone_id': z['zone_id'].to_numpy(), 'T': T, 'B': B,
                'row_create': z['row_create'].to_numpy(), 'row_kill': z['row_kill'].to_numpy(),
                'bar_create': z['bar_create'].to_numpy(), 'created_ts': z['created_ts'].to_numpy(),
                'height_atr': z['height_atr'].to_numpy(),
            }))
    same = pd.concat(same, ignore_index=True)
    same['zkey'] = np.arange(len(same))
    same['j_c'] = np.searchsorted(i0_3, same['row_create'].to_numpy(), 'left')
    opp = pd.concat(opp, ignore_index=True)

    # 1) touches, per unique (arm, sig) window
    win = trades_d[['arm', 'sig']].drop_duplicates().reset_index(drop=True)
    pairs = Z.find_touches(win['arm'].to_numpy(), win['sig'].to_numpy(), same, l3, c3, i0_3)
    pairs = pairs.merge(same[['zkey', 'key', 'zone_id', 'T', 'B', 'bar_create', 'created_ts',
                              'height_atr']], on='zkey', how='left')
    pairs['tf'] = np.array([keys[k][1] for k in pairs['key']])

    # visit number of the visit that contains the last touch (counted on the zone's timeframe)
    visit = np.zeros(len(pairs), dtype=np.int64)
    for tf in Z.TFS:
        bh = htf[tf]
        low_h = bh['l'] if d == 1 else -bh['h']
        h_of_3m = np.searchsorted(bh['i0'], i0_3, 'right') - 1
        sel = np.flatnonzero(pairs['tf'].to_numpy() == tf)
        H = h_of_3m[pairs['j_last'].to_numpy()[sel]]
        sub = pd.DataFrame({'pos': sel, 'zkey': pairs['zkey'].to_numpy()[sel], 'H': H,
                            'c': pairs['bar_create'].to_numpy()[sel], 'T': pairs['T'].to_numpy()[sel]})
        for zk, g in sub.groupby('zkey', sort=False):
            c, top = int(g['c'].iat[0]), float(g['T'].iat[0])
            Hs = g['H'].to_numpy()
            assert Hs.min() >= c + 1, 'touch before the zone existed'
            cum = Z.visit_starts(low_h, c, int(Hs.max()), top)
            visit[g['pos'].to_numpy()] = cum[Hs - (c + 1)]
    pairs['visit'] = visit
    pairs['age_h'] = (b3['ts'][pairs['j_last'].to_numpy()] - pairs['created_ts'].to_numpy()) / 3600

    # primary zone per (window, key) at the default lookback: the deepest one reached (lowest B)
    lb = Z.DEFAULT_LB
    hit = pairs[pairs[f'hit_{lb}']]
    prim = hit.sort_values(['w', 'key', 'B'], kind='stable').drop_duplicates(['w', 'key'])
    n_touch = hit.groupby(['w', 'key']).size().rename('n')
    prim = prim.merge(n_touch, left_on=['w', 'key'], right_index=True, how='left')
    height = prim['T'] - prim['B']
    prim['depth'] = np.where(height > 0, (prim['T'] - prim[f'minlow_{lb}']) / height, np.nan)

    # 2) room to the nearest opposing zone, per unique signal bar
    sig_u = np.unique(trades_d['sig'].to_numpy())
    entry = h3[sig_u]
    risk = entry - (l3[sig_u] - 0.10 * atr3[sig_u])            # planned candle_b10 risk
    a3 = atr3[sig_u]
    dist = Z.nearest_opposing(sig_u, entry, np.maximum(risk, a3), opp, i1_3, len(keys))
    room_R = np.minimum(dist / risk[:, None], Z.ROOM_CAP)
    room_atr = np.minimum(dist / a3[:, None], Z.ROOM_CAP)

    # 3) assemble per window, then per trade
    wc = {}
    any_hit = {L: np.zeros(len(win), bool) for L in Z.LOOKBACKS}
    for key, (defn, tf) in enumerate(keys):
        p = f'zone_{defn}_{tf}'
        for L in Z.LOOKBACKS:
            hw = pairs.loc[pairs['key'].eq(key) & pairs[f'hit_{L}'], 'w'].unique()
            flag = np.zeros(len(win), bool)
            flag[hw] = True
            any_hit[L] |= flag
            wc[p if L == lb else f'{p}_lb{L}'] = flag
        pk = prim[prim['key'] == key].set_index('w').reindex(win.index)
        wc[f'{p}_n'] = pk['n'].fillna(0).astype(int).to_numpy()
        wc[f'{p}_fresh'] = (pk['visit'] == 1).to_numpy()
        wc[f'{p}_touch_num'] = pk['visit'].to_numpy(float)
        wc[f'{p}_depth'] = pk['depth'].to_numpy()
        wc[f'{p}_height_atr'] = pk['height_atr'].to_numpy()
        wc[f'{p}_age_h'] = pk['age_h'].to_numpy()
        wc[f'{p}_lag_bars'] = (win['sig'] - pk['j_last']).to_numpy(float)
        T, B = pk['T'].to_numpy(), pk['B'].to_numpy()
        wc[f'{p}_top'], wc[f'{p}_bot'] = (T, B) if d == 1 else (-B, -T)   # back to real prices
        wc[f'{p}_zone_id'] = pk['zone_id'].fillna(-1).astype(int).to_numpy()
    for L in Z.LOOKBACKS:
        wc['zone_any' if L == lb else f'zone_any_lb{L}'] = any_hit[L]
    wf = pd.concat([win, pd.DataFrame(wc, index=win.index)], axis=1)

    feat = trades_d[['trade_id', 'arm', 'sig', 'atr_sig', 'fill_k', 'fill_px']].merge(
        wf, on=['arm', 'sig'], how='left')
    si = np.searchsorted(sig_u, feat['sig'].to_numpy())
    tc = {}
    for key, (defn, tf) in enumerate(keys):
        p = f'zone_{defn}_{tf}'
        tc[f'{p}_room_R'] = room_R[si, key]
        tc[f'{p}_room_atr'] = room_atr[si, key]
        edge = feat[f'{p}_bot'] if d == 1 else feat[f'{p}_top']
        tc[f'{p}_stop'] = (edge - d * STOP_BUFFER_ATR * feat['atr_sig']).to_numpy()
    tc['zone_room_R'] = room_R.min(axis=1)[si]
    tc['zone_room_atr'] = room_atr.min(axis=1)[si]
    return pd.concat([feat, pd.DataFrame(tc, index=feat.index)], axis=1), prim


def aggregate(feat: pd.DataFrame) -> pd.DataFrame:
    flags = [f'zone_{d}_{tf}' for d, tf in KEYS]
    ac = {'zone_confluence': feat[flags].sum(axis=1).astype(int),
          'zone_n_defs': sum(feat[[f'zone_{d}_{tf}' for tf in Z.TFS]].any(axis=1).astype(int)
                             for d in Z.DEFS)}
    for tf in Z.TFS:
        ac[f'zone_{tf}_any'] = feat[[f'zone_{d}_{tf}' for d in Z.DEFS]].any(axis=1)
    ac['zone_both_tf'] = ac['zone_15_any'] & ac['zone_30_any']
    ac['zone_any_fresh'] = feat[[f'zone_{d}_{tf}_fresh' for d, tf in KEYS]].any(axis=1)
    return pd.concat([feat, pd.DataFrame(ac, index=feat.index)], axis=1)


def zone_stop_outcomes(trades: pd.DataFrame, feat: pd.DataFrame, m1: dict) -> pd.DataFrame:
    """engine.simulate_outcomes with the stop beyond each touched zone (shorts on mirrored m1)."""
    frames = []
    for d, mm in ((1, m1), (-1, E.mirror_m1(m1))):
        f = feat[trades['dir'].to_numpy() == d]
        stops = np.column_stack([f[f'zone_{k}_{tf}_stop'].to_numpy() for k, tf in KEYS])
        use = np.isfinite(stops).any(axis=1)
        f, stops = f[use], stops[use]
        fk = f['fill_k'].to_numpy()
        fp = d * f['fill_px'].to_numpy()
        res = E.simulate_outcomes(mm, fk, fp, d * stops)
        for si, (defn, tf) in enumerate(KEYS):
            ok = np.isfinite(stops[:, si])
            oc = pd.DataFrame(res[ok, si, :], columns=E.OUTCOME_COLS)
            risk = fp[ok] - d * stops[ok, si]
            oc.insert(0, 'trade_id', f['trade_id'].to_numpy()[ok])
            oc.insert(1, 'stop_type', f'zone_{defn}_{tf}')
            oc.insert(2, 'stop_px', stops[ok, si])
            oc.insert(3, 'risk', risk)
            oc.insert(4, 'risk_atr', risk / f['atr_sig'].to_numpy()[ok])
            frames.append(oc)
    out = pd.concat(frames, ignore_index=True)
    out['stop_type'] = out['stop_type'].astype('category')
    return out


def main():
    t0 = time.time()
    m1 = E.load_m1()
    b3 = E.make_bars(m1, 3)
    atr3 = E.atr(b3, 14)
    trades, _ = E.load_universe(3, 10)
    print(f'{len(trades):,} trades ({time.time() - t0:.0f}s)', flush=True)

    zones, htf = {}, {}
    for tf in Z.TFS:
        htf[tf] = E.make_bars(m1, tf)
        for defn in Z.DEFS:
            zl = Z.build_zones(m1, defn, tf, htf[tf])
            zl.to_pickle(Z.HERE / f'zones_{defn}_{tf}.pkl')
            zones[(defn, tf)] = zl
            print(f'  zones {defn:5s} {tf}m: {len(zl):6d}', flush=True)

    feats = []
    for d in (1, -1):
        td = trades[trades['dir'] == d]
        f, _ = side_features(d, td, zones, b3, htf, atr3)
        feats.append(f)
        print(f'  dir {d:+d}: {len(td):,} trades, {f["zone_any"].mean():.1%} at a zone '
              f'({time.time() - t0:.0f}s)', flush=True)
    feat = pd.concat(feats, ignore_index=True)
    feat = feat.set_index('trade_id').reindex(trades['trade_id'])
    assert feat.index.is_unique and len(feat) == len(trades)
    feat = aggregate(feat)

    oc = zone_stop_outcomes(trades, feat.reset_index(), m1)
    oc.to_pickle(STOP_OUTCOMES_PATH)
    print(f'  zone-stop outcomes: {len(oc):,} rows ({time.time() - t0:.0f}s)', flush=True)

    feat = feat.drop(columns=['arm', 'sig', 'atr_sig', 'fill_k', 'fill_px'])
    FEATURES_PATH.parent.mkdir(parents=True, exist_ok=True)
    feat.to_pickle(FEATURES_PATH)
    print(f'{feat.shape[1]} feature columns -> {FEATURES_PATH} ({time.time() - t0:.0f}s)')


if __name__ == '__main__':
    main()
