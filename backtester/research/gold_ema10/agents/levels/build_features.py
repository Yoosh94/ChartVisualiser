"""
Regenerate features/levels.pkl end to end (agent `levels`):

  python agents/levels/build_features.py

One row per trade of output/universe_3m_ema10.pkl (index trade_id). Columns are documented in
reports/levels.md; level definitions and the no-lookahead rules are in levels_lib.py.
Also writes agents/levels/cache/codes_<conv>.npz (interaction codes for every window x tolerance)
for the analysis scripts.
"""
from __future__ import annotations

import time
from pathlib import Path

import numpy as np
import pandas as pd

import levels_lib as LL

HERE = Path(__file__).resolve().parent
FEATURES = LL.ROOT / 'features' / 'levels.pkl'
CACHE = HERE / 'cache'


def build() -> pd.DataFrame:
    t0 = time.time()
    m1, b, trades, _ = LL.load_all()
    print(f'loaded {len(trades):,} trades ({time.time() - t0:.0f}s)', flush=True)
    N = len(trades)
    d = trades['dir'].to_numpy(np.float64)
    entry, stop_b10, risk_b10, atr = LL.trade_geometry(trades)
    cols: dict[str, object] = {}
    CACHE.mkdir(exist_ok=True)
    fam_idx = {f: [i for i, n in enumerate(LL.LEVELS) if LL.FAMILY[n] == f] for f in LL.FAMILIES}
    names = np.array(LL.LEVELS + ('',), dtype=object)

    for conv in LL.CONVENTIONS:
        lv = LL.level_arrays(m1, b, conv)
        res = LL.compute_interactions(trades, b, lv)
        codes = res['codes'][(LL.DEFAULT_W, LL.DEFAULT_K)]
        L = res['L']
        p = f'lvl_{conv}_'
        for li, name in enumerate(LL.LEVELS):
            cols[p + name] = LL.as_cat(codes[:, li])
        for li, name in enumerate(LL.LEVELS):
            cols[p + name + '_dist_atr'] = res['dist_atr'][:, li]
        for li, name in enumerate(LL.LEVELS):
            cols[p + name + '_lowx_atr'] = res['lowx_atr'][:, li]
            cols[p + name + '_closex_atr'] = res['closex_atr'][:, li]

        inter = codes >= LL.BOUNCE
        cols[p + 'any'] = LL.as_cat(LL.strongest(codes))
        cols[p + 'any_bounce'] = (codes == LL.BOUNCE).any(axis=1)
        cols[p + 'any_sweep'] = (codes == LL.SWEEP).any(axis=1)
        cols[p + 'any_reclaim'] = (codes == LL.RECLAIM).any(axis=1)
        cols[p + 'count'] = inter.sum(axis=1).astype(np.int8)
        for f in LL.FAMILIES:
            cols[p + 'fam_' + f] = LL.as_cat(LL.strongest(codes, fam_idx[f]))

        # nearest interacted level (highest support level for a long) and a stop just beyond it
        Lint = np.where(inter, L, -np.inf)
        near = Lint.argmax(axis=1)
        has = inter.any(axis=1)
        rows = np.arange(N)
        Ln = np.where(has, L[rows, near], np.nan)
        cols[p + 'near'] = pd.Categorical(np.where(has, names[near], ''), categories=list(names))
        cols[p + 'near_int'] = LL.as_cat(np.where(has, codes[rows, near], LL.NONE))
        cols[p + 'near_dist_atr'] = np.where(has, res['dist_atr'][rows, near], np.nan).astype(np.float32)
        lstop = Ln - (LL.DEFAULT_K + LL.STOP_BUFFER_ATR) * atr
        cols[p + 'lstop_px'] = d * lstop
        cols[p + 'lstop_risk_atr'] = ((entry - lstop) / atr).astype(np.float32)

        # room to run: nearest known level strictly beyond the entry (above for a long)
        above = np.where(np.isfinite(L) & (L > entry[:, None]), L - entry[:, None], np.inf)
        ri = above.argmin(axis=1)
        room = above[rows, ri]
        has_room = np.isfinite(room)
        cols[p + 'room_lvl'] = pd.Categorical(np.where(has_room, names[ri], ''), categories=list(names))
        cols[p + 'room_atr'] = np.where(has_room, room / atr, np.nan).astype(np.float32)
        cols[p + 'room_R'] = np.where(has_room, room / risk_b10, np.nan).astype(np.float32)

        # sensitivity: strongest interaction for every window x tolerance
        for (w, k), c in res['codes'].items():
            if (w, k) != (LL.DEFAULT_W, LL.DEFAULT_K):
                cols[p + f'any_w{w}_k{int(round(k * 100)):03d}'] = LL.as_cat(LL.strongest(c))
        np.savez_compressed(CACHE / f'codes_{conv}.npz',
                            trade_id=trades['trade_id'].to_numpy().astype(str),
                            L=L.astype(np.float64),
                            **{f'w{w}_k{int(round(k * 100)):03d}': c for (w, k), c in res['codes'].items()})
        print(f'  {conv}: done ({time.time() - t0:.0f}s)', flush=True)

    df = pd.DataFrame(cols, index=pd.Index(trades['trade_id'].to_numpy(), name='trade_id'))
    return df


def main():
    t0 = time.time()
    df = build()
    FEATURES.parent.mkdir(exist_ok=True)
    df.to_pickle(FEATURES)
    print(f'{df.shape[0]:,} rows x {df.shape[1]} cols -> {FEATURES} ({time.time() - t0:.0f}s)')


if __name__ == '__main__':
    main()
