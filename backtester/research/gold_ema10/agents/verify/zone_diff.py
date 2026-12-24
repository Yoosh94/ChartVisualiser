"""Explain every difference between my 30m order-block list and the zones agent's."""
import sys
from pathlib import Path
import numpy as np, pandas as pd
sys.path.insert(0, str(Path(__file__).parent))
import compare, indep
from features_check import order_blocks

m = compare.load_all()
b = indep.make_bars(m, 30)
o, h, l, c, ts = b["o"], b["h"], b["l"], b["c"], b["ts"]
mine = order_blocks(b, brk_in_extreme=False)   # my first, literal reading
theirs = pd.read_pickle(compare.ROOT / "agents" / "zones" / "zones_ob_30.pkl")
key = ["side", "created_ts", "top", "bottom"]
j = mine.merge(theirs[key + ["bar_def0", "bar_create"]], on=key, how="outer", indicator=True, suffixes=("_me", "_en"))
print(j._merge.value_counts().to_dict())
# group by creating bar and side: same BOS event, different OB candle?
ev_me = mine.groupby(["side", "bar_create"]).size()
ev_en = theirs.groupby(["side", "bar_create"]).size()
only_en = j[j._merge == "right_only"]
only_me = j[j._merge == "left_only"]
same_event = only_en.set_index(["side", "bar_create_en"]).index.isin(ev_me.index)
print(f"theirs-only zones: {len(only_en)}; of which the same BOS bar exists in my list (different OB candle): {same_event.sum()}")
same_event_me = only_me.set_index(["side", "bar_create_me"]).index.isin(ev_en.index)
print(f"mine-only zones: {len(only_me)}; of which the same BOS bar exists in theirs: {same_event_me.sum()}")
n = len(c)
print("mine-only zones created at the last bar:", int((only_me.bar_create_me >= n - 1).sum()))
# classify: is the BOS bar's own low (high for supply) the extreme of p+1..i ?
cats = {}
for _, r in only_en.iterrows():
    s, i, jj = int(r.side), int(r.bar_create_en), int(r.bar_def0)
    # find the swing: my list has the same event -> take my OB bar; else reconstruct the pivot as the last confirmed before i
    rec = mine[(mine.side == s) & (mine.bar_create == i)]
    my_ob = int(rec.bar_ob.iloc[0]) if len(rec) else None
    if s == 1:
        brk_is_ext = l[i] <= l[jj:i].min()
    else:
        brk_is_ext = h[i] >= h[jj:i].max()
    k = ("same BOS, BOS bar holds the extreme" if (my_ob is not None and brk_is_ext) else
         "same BOS, other" if my_ob is not None else
         "BOS not in my list")
    cats[k] = cats.get(k, 0) + 1
print("theirs-only classification:", cats)
ex = only_en.iloc[0]
s, i = int(ex.side), int(ex.bar_create_en)
rec = mine[(mine.side == s) & (mine.bar_create == i)]
print("\nexample:", ex.to_dict())
print("my zone for the same BOS:", rec.to_dict("records"))
lo = int(min(ex.bar_def0, rec.bar_ob.min() if len(rec) else ex.bar_def0)) - 4
for q in range(lo, i + 1):
    lon = pd.Timestamp(int(ts[q]), unit="s", tz="UTC").tz_convert("Europe/London").strftime("%Y-%m-%d %H:%M %Z")
    tag = (" <theirs OB" if q == ex.bar_def0 else "") + (" <my OB" if len(rec) and q == rec.bar_ob.iloc[0] else "") + (" <BOS" if q == i else "")
    print(f"  [{q}] {lon} O={o[q]:.3f} H={h[q]:.3f} L={l[q]:.3f} C={c[q]:.3f} {'bear' if c[q] < o[q] else 'bull'}{tag}")
