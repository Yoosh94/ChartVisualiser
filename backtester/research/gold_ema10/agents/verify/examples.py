"""Reproducing examples for the report's findings."""
import sys
from pathlib import Path
import numpy as np, pandas as pd
sys.path.insert(0, str(Path(__file__).parent))
import compare, indep

def lon(ts):
    return pd.Timestamp(int(ts), unit="s", tz="UTC").tz_convert("Europe/London").strftime("%Y-%m-%d %H:%M %Z")

m = compare.load_all(); bars = indep.make_bars(m, 3); ema = indep.ema_tv(bars["c"], 10)
u = pd.read_pickle(compare.ROOT / "output" / "universe_3m_ema10.pkl"); T, O = u["trades"], u["outcomes"]

print("### F1: SPEC-valid `next` trade that the engine drops")
j = pd.read_pickle(compare.WORK / "j_default.pkl")
ex = j[(j._merge == "left_only") & (j["mode"] == "next") & (j.window == "2026-01") & (j.dir == 1)].iloc[0]
s, k = int(ex.sig_me), int(ex.fill_k_me)
print(f"signal bar [{s}] {lon(bars['ts'][s])} O={bars['o'][s]} H={bars['h'][s]} L={bars['l'][s]} C={bars['c'][s]} EMA={ema[s]:.3f}")
print(f"  arm [{int(ex.arm_me)}] {lon(bars['ts'][int(ex.arm_me)])} close {bars['c'][int(ex.arm_me)]} < EMA {ema[int(ex.arm_me)]:.3f}")
for kk in range(bars["i0"][s + 1], bars["i1"][s + 1]):
    print(f"  next bar 1m {lon(m['ts'][kk])}: O={m['o'][kk]} H={m['h'][kk]} L={m['l'][kk]} C={m['c'][kk]}"
          f"{'  <- low <= signal low (engine cancels here)' if m['l'][kk] <= bars['l'][s] and kk < k else ''}"
          f"{'  <- high > signal high: SPEC fill' if kk == k else ''}")
print(f"  engine has fixed/trail trades at this fill_ts? {sorted(T[(T.fill_ts == int(ex.fill_ts)) & (T.dir == 1)]['mode'].tolist())}"
      f"; engine next trade? {bool(((T.fill_ts == int(ex.fill_ts)) & (T.dir == 1) & (T['mode'] == 'next')).any())}")
print(f"  my candle-stop outcome if taken: mfe_eod={ex.mfe_eod_me:.3f} stopped={ex.stopped_eod_me} amb={ex.amb_fill_me}")

print("\n### F2: truncated final session")
last = T[T.sess_ny == T.sess_ny.max()]
oc = O[(O.stop_type == "candle") & O.trade_id.isin(last.trade_id)].set_index("trade_id")
live = oc[oc.stopped_eod == 0]
print(f"final session trades {len(last)}, still open at the data end (candle stop): {len(live)}; data ends {lon(m['ts'][-1])}")
tid = live.index[0]
t = T.set_index("trade_id").loc[tid]
print(f"  e.g. {tid} filled {t.fill_lon} London: candle stopped_eod=0, rclose_eod={live.loc[tid, 'rclose_eod']:.3f} marked at "
      f"{lon(m['ts'][m['sess_end_idx'][int(t.fill_k)]])} instead of the 22:00 London close")

print("\n### F3: `leg` stop starts at the LAST close below the EMA, not the start of the pullback")
F = T[(T["mode"] == "fixed") & (T.dir == 1) & (T.year == 2023)]
for _, t in F.iterrows():
    a, s = int(t.arm), int(t.sig)
    r0 = a
    while bars["c"][r0 - 1] < ema[r0 - 1]:
        r0 -= 1
    full, leg = bars["l"][r0:s + 1].min(), bars["l"][a:s + 1].min()
    if full < leg - 1.0 and a - r0 >= 3:
        print(f"  {t.trade_id}: below-EMA run starts [{r0}] {lon(bars['ts'][r0])}, arm [{a}] {lon(bars['ts'][a])}, sig [{s}] {lon(bars['ts'][s])}")
        for jb in range(r0, s + 1):
            print(f"     [{jb}] {lon(bars['ts'][jb])} L={bars['l'][jb]:.3f} C={bars['c'][jb]:.3f} EMA={ema[jb]:.3f} {'below' if bars['c'][jb] < ema[jb] else 'above'}")
        eng_leg = O[(O.trade_id == t.trade_id) & (O.stop_type == 'leg')].stop_px.iloc[0]
        print(f"     engine leg stop {eng_leg:.3f} (= min low arm..sig); the pullback's low was {full:.3f}")
        break
