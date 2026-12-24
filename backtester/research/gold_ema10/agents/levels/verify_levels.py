"""
Independent check of levels_lib against a deliberately naive re-implementation that works on real
(un-mirrored) prices and London/New York wall-clock datetimes. Run: python verify_levels.py
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import levels_lib as LL


def main():
    m1, b, trades, _ = LL.load_all()
    feat = pd.read_pickle(LL.ROOT / 'features' / 'levels.pkl')
    ts = pd.to_datetime(m1['ts'], unit='s', utc=True)
    lon = ts.tz_convert('Europe/London')
    ny = ts.tz_convert('America/New_York')
    df = pd.DataFrame({'o': m1['o'], 'h': m1['h'], 'l': m1['l'], 'c': m1['c'],
                       'lon': lon.tz_localize(None), 'ny': ny.tz_localize(None)})
    # naive session keys
    df['ny_sess'] = (df['ny'] + pd.Timedelta(hours=7)).dt.normalize()
    ld = df['lon'].dt.normalize()
    ld = ld.where(df['lon'].dt.dayofweek != 6, ld + pd.Timedelta(days=1))
    # holiday stubs: London days holding only the 23:00-24:00 hour -> next London day
    cnt = ld.map(ld.value_counts())
    stub = (cnt < 300) & (df['lon'].dt.hour >= 22)
    ld = ld.where(~stub, ld + pd.Timedelta(days=1))
    df['ldn_sess'] = ld

    def period_stats(key, open_mask):
        g = df.groupby(key, sort=True)
        st = pd.DataFrame({'hi': g['h'].max(), 'lo': g['l'].min(), 'cl': g['c'].last()})
        st['op'] = df[open_mask].groupby(key[open_mask])['o'].first().reindex(st.index)
        st['op_time'] = df[open_mask].groupby(key[open_mask])['lon'].first().reindex(st.index)
        return st

    conv_keys = {}
    for conv in ('ny', 'ldn'):
        day = df['ny_sess'] if conv == 'ny' else df['ldn_sess']
        wk = day - pd.to_timedelta(day.dt.dayofweek, unit='D')
        mo = day.dt.to_period('M')
        om = pd.Series(True, index=df.index) if conv == 'ny' else (df['lon'].dt.normalize() == day)
        conv_keys[conv] = dict(day=(day, period_stats(day, om)), week=(wk, period_stats(wk, om)),
                               month=(mo, period_stats(mo, om)))
    asia_mask = (df['lon'].dt.normalize() < df['ny_sess']) | (df['lon'].dt.hour < 6)
    asia = df[asia_mask].groupby(df['ny_sess'][asia_mask]).agg(hi=('h', 'max'), lo=('l', 'min'))

    rng = np.random.default_rng(11)
    sample = trades.iloc[rng.choice(len(trades), 1500, replace=False)]
    bad_lv = bad_int = checked = 0
    for _, t in sample.iterrows():
        s = int(t['sig'])
        r0 = int(b['i0'][s])                    # first 1m row of the signal bar
        bar_lon = df['lon'].iat[r0]
        for conv in ('ny', 'ldn'):
            ck = conv_keys[conv]
            exp = {}
            for per, names in (('day', ('PDH', 'PDL', 'PDO', 'PDC', 'DO')),
                               ('week', ('PWH', 'PWL', 'PWO', 'PWC', 'WO')),
                               ('month', ('PMH', 'PML', None, 'PMC', 'MO'))):
                key, st = ck[per]
                cur = key.iat[r0]
                pos = st.index.get_loc(cur)
                prev = st.iloc[pos - 1] if pos > 0 else None
                for nm, col in zip(names[:4], ('hi', 'lo', 'op', 'cl')):
                    if nm:
                        exp[nm] = np.nan if prev is None else prev[col]
                row = st.iloc[pos]
                exp[names[4]] = row['op'] if (pd.notna(row['op_time']) and row['op_time'] <= bar_lon) else np.nan
            asia_known = bar_lon.hour * 60 + bar_lon.minute + 3 >= 360   # signal bar closes >= 06:00
            if asia_known and bar_lon.normalize() in asia.index:
                exp['ASH'] = asia.loc[bar_lon.normalize(), 'hi']
                exp['ASL'] = asia.loc[bar_lon.normalize(), 'lo']
            else:
                exp['ASH'] = exp['ASL'] = np.nan

            # naive interactions (real prices, both directions), default window & tolerance
            dsign = int(t['dir'])
            tol = LL.DEFAULT_K * t['atr_sig']
            w0 = max(int(t['arm']) - LL.DEFAULT_W, 0)
            for nm in LL.LEVELS:
                Lv = exp[nm]
                got = feat.at[t['trade_id'], f'lvl_{conv}_{nm}']
                if not np.isfinite(Lv):
                    want = 'na'
                elif (dsign == 1 and t['sig_c'] < Lv) or (dsign == -1 and t['sig_c'] > Lv):
                    want = 'opp'
                else:
                    # bars that may interact: after the level became final
                    if nm in ('DO', 'WO', 'MO'):
                        key, st = ck[{'DO': 'day', 'WO': 'week', 'MO': 'month'}[nm]]
                        t_from = st.loc[key.iat[r0], 'op_time']
                        ok = lambda j: df['lon'].iat[b['i0'][j]] > t_from
                    elif nm in ('ASH', 'ASL'):
                        dd = bar_lon.normalize()
                        ok = lambda j: (df['lon'].iat[b['i0'][j]].normalize() == dd
                                        and df['lon'].iat[b['i0'][j]].hour >= 6)
                    else:
                        per = {'PD': 'day', 'PW': 'week', 'PM': 'month'}[nm[:2]]
                        key = ck[per][0]
                        cur = key.iat[r0]
                        ok = lambda j: key.iat[b['i0'][j]] == cur
                    lows, closes = [], []
                    for j in range(w0, s + 1):
                        if ok(j):
                            lows.append(b['l'][j] if dsign == 1 else b['h'][j])
                            closes.append(b['c'][j])
                    if dsign == 1:
                        rec = any(c < Lv - tol for c in closes)
                        swp = any(x < Lv - tol for x in lows)
                        bnc = any(x <= Lv + tol for x in lows)
                    else:
                        rec = any(c > Lv + tol for c in closes)
                        swp = any(x > Lv + tol for x in lows)
                        bnc = any(x >= Lv - tol for x in lows)
                    want = 'reclaim' if rec else 'sweep' if swp else 'bounce' if bnc else 'none'
                checked += 1
                if got != want:
                    bad_int += 1
                    if bad_int <= 10:
                        print('INTERACTION MISMATCH', conv, nm, t['trade_id'], 'naive', want, 'lib', got)
    print(f'interactions: {checked} level-trade pairs checked, {bad_int} mismatches')

    # level values: recompute dist_atr from naive levels for the same sample
    for conv in ('ny', 'ldn'):
        ck = conv_keys[conv]
        mism = 0
        tot = 0
        for _, t in sample.iterrows():
            r0 = int(b['i0'][int(t['sig'])])
            bar_lon = df['lon'].iat[r0]
            for nm in LL.LEVELS:
                if nm in ('ASH', 'ASL'):
                    if bar_lon.hour * 60 + bar_lon.minute + 3 >= 360 and bar_lon.normalize() in asia.index:
                        Lv = asia.loc[bar_lon.normalize(), 'hi' if nm == 'ASH' else 'lo']
                    else:
                        Lv = np.nan
                else:
                    per = {'PD': 'day', 'PW': 'week', 'PM': 'month', 'DO': 'day', 'WO': 'week', 'MO': 'month'}[nm[:2]]
                    key, st = ck[per]
                    pos = st.index.get_loc(key.iat[r0])
                    if nm in ('DO', 'WO', 'MO'):
                        row = st.iloc[pos]
                        Lv = row['op'] if (pd.notna(row['op_time']) and row['op_time'] <= bar_lon) else np.nan
                    else:
                        col = {'H': 'hi', 'L': 'lo', 'O': 'op', 'C': 'cl'}[nm[2]]
                        Lv = st.iloc[pos - 1][col] if pos > 0 else np.nan
                want = t['dir'] * (t['sig_c'] - Lv) / t['atr_sig']
                got = feat.at[t['trade_id'], f'lvl_{conv}_{nm}_dist_atr']
                tot += 1
                if not ((np.isnan(want) and np.isnan(got)) or abs(want - got) < 1e-3):
                    mism += 1
                    if mism <= 10:
                        print('LEVEL MISMATCH', conv, nm, t['trade_id'], t['fill_lon'], 'naive', want, 'lib', got)
        print(f'level values {conv}: {tot} checked, {mism} mismatches')


if __name__ == '__main__':
    main()
