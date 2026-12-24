"""Extra zone-timing discrimination variants + clearer hand examples (open air with a live zone
10-20R away; trend example from 2023)."""
import sys
from pathlib import Path
import numpy as np, pandas as pd
sys.path.insert(0, str(Path(__file__).parent))
import compare, indep
from features_check import order_blocks, room_R

def lon(ts):
    return pd.Timestamp(int(ts), unit="s", tz="UTC").tz_convert("Europe/London").strftime("%a %Y-%m-%d %H:%M %Z")

m = compare.load_all(); b3 = indep.make_bars(m, 3); b30 = indep.make_bars(m, 30)
atr3 = indep.atr_tv(b3["h"], b3["l"], b3["c"], 14)
u = pd.read_pickle(compare.ROOT / "output" / "universe_3m_ema10.pkl"); T = u["trades"]
fz = pd.read_pickle(compare.ROOT / "features" / "zones.pkl").loc[T.trade_id]
ft = pd.read_pickle(compare.ROOT / "features" / "trend.pkl").loc[T.trade_id]
zones = order_blocks(b30)
en = fz.zone_ob_30_room_R.to_numpy(); oa = en >= 10
dv = ((T["mode"] == "fixed") & (T.lon_min >= 360) & (T.lon_min < 600)).to_numpy()
BIG = np.iinfo(np.int64).max
for name, z in (("zone usable from its BOS bar's OPEN (before the BOS close)", zones.assign(created_ts=zones.created_ts - 1800)),
                ("zone dead from its kill bar's OPEN (kill known before that close)",
                 zones.assign(killed_ts=np.where(zones.killed_ts == BIG, BIG, zones.killed_ts - 1800))),
                ("kills ignored (every zone alive forever after creation)", zones.assign(killed_ts=BIG))):
    r = room_R(T, b3, atr3, z)[0]
    print(f"zones variant '{name}': room differs on {int((~np.isclose(r, en, rtol=1e-5, atol=1e-6)).sum())} trades, "
          f"open-air flag on {int(((r >= 10) != oa).sum())} (default view {int((((r >= 10) != oa) & dv).sum())})")

# open-air example with a live opposing zone 10-20R away
r, dist, nz = room_R(T, b3, atr3, zones)
i = int(np.flatnonzero(oa & (en < 20) & dv & (T.dir == 1).to_numpy() & (T.year == 2023).to_numpy())[0])
t = T.iloc[i]; s = int(t.sig); tc = t.sig_ts + 180
entry = b3["h"][s]; risk = entry - (b3["l"][s] - 0.1 * atr3[s])
print(f"\nopen air example {t.trade_id}: signal {lon(t.sig_ts)}-{lon(tc)[-9:]}, entry {entry:.3f}, risk {risk:.3f} "
      f"(= {risk / atr3[s]:.2f} ATR), stored room {en[i]:.3f}")
z = zones[zones.side == -1].copy()
z["alive"] = (z.created_ts <= tc) & (z.killed_ts > tc)
z = z[z.top > entry].assign(dist=lambda x: np.maximum(x.bottom - entry, 0)).sort_values("dist")
for _, q in pd.concat([z[z.alive].head(2), z[~z.alive].head(2)]).iterrows():
    kill = lon(q.killed_ts) if q.killed_ts < BIG else "never"
    print(f"   supply OB {q.bottom:.3f}-{q.top:.3f}: created (BOS close) {lon(q.created_ts)}, killed {kill}: "
          f"{'ALIVE' if q.alive else 'dead/not yet'} at the signal close, dist {q.dist:.3f} = {q.dist / risk:.2f}R")

# trend example, 2023, signal mid-30m-bar
close_ts = b30["ts"] + 1800
e21 = indep.ema_tv(b30["c"], 21); a30 = indep.atr_tv(b30["h"], b30["l"], b30["c"], 14)
k = int(np.flatnonzero((T.year == 2023).to_numpy() & ((T.sig_ts.to_numpy() + 180) % 1800 != 0) & (T.dir == -1).to_numpy()
                       & (ft.trend_30_slope_align.astype(str).to_numpy() == "with"))[0])
t = T.iloc[k]; tc = int(t.sig_ts) + 180
J = int(np.searchsorted(close_ts, tc, "right") - 1)
print(f"\ntrend example {t.trade_id}: signal closes {lon(tc)}; forming 30m bar {lon(b30['ts'][J + 1])} (closes "
      f"{lon(close_ts[J + 1])}) NOT used; J = {lon(b30['ts'][J])} (closed {lon(close_ts[J])}); "
      f"EMA21[J] {e21[J]:.4f}, EMA21[J-3] {e21[J - 3]:.4f} ({lon(b30['ts'][J - 3])}), ATR14[J] {a30[J]:.4f} -> "
      f"slope {(e21[J] - e21[J - 3]) / a30[J]:.4f} (stored {ft.trend_30_slope_atr.iloc[k]:.4f}); dir -1 -> "
      f"{ft.trend_30_slope_align.iloc[k]}")
