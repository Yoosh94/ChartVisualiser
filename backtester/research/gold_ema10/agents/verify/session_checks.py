"""Session-boundary facts from the raw data: last-session truncation, odd gaps, DST-mismatch closes."""
import sys
from pathlib import Path
import numpy as np, pandas as pd
sys.path.insert(0, str(Path(__file__).parent))
import compare

m = compare.load_all()
ts, sess = m["ts"], m["sess_ny"]
def utc(x): return pd.Timestamp(int(x), unit="s", tz="UTC")
def lon(x): return utc(x).tz_convert("Europe/London").strftime("%a %Y-%m-%d %H:%M %Z")
def ny(x): return utc(x).tz_convert("America/New_York").strftime("%a %H:%M %Z")

# 1) the final session in the data is incomplete
last_sess = sess[-1]
k_first = np.flatnonzero(sess == last_sess)[0]
print("final session", pd.Timestamp("1970-01-01") + pd.Timedelta(days=int(last_sess)),
      "rows", (sess == last_sess).sum(), "from", lon(ts[k_first]), "to", lon(ts[-1]), "(NY", ny(ts[-1]), ")")
u = pd.read_pickle(compare.ROOT / "output" / "universe_3m_ema10.pkl")
T = u["trades"]
tr_last = T[T.sess_ny == last_sess]
print("trades filled in that truncated session:", len(tr_last), tr_last.groupby("mode").size().to_dict())

# 2) session end times (London) by session, and where they are not 22:00 London
ends = m["sess_end_idx"][np.r_[0, np.flatnonzero(np.diff(sess) != 0) + 1]]
end_lon = pd.to_datetime(ts[ends] + 60, unit="s", utc=True).tz_convert("Europe/London")
end_ny = pd.to_datetime(ts[ends] + 60, unit="s", utc=True).tz_convert("America/New_York")
df = pd.DataFrame({"sess": pd.Timestamp("1970-01-01") + pd.to_timedelta(sess[ends], unit="D"),
                   "end_lon": end_lon.strftime("%H:%M"), "end_ny": end_ny.strftime("%H:%M")})
print("session close (end of last 1m bar), NY clock:", df.end_ny.value_counts().head(8).to_dict())
print("session close, London clock:", df.end_lon.value_counts().head(8).to_dict())
mism = df[(df.end_ny == "17:00") & (df.end_lon == "21:00")]
print("sessions closing 17:00 NY = 21:00 London (DST-mismatch weeks):", len(mism))
print(mism.sess.dt.strftime("%Y-%m-%d").groupby(mism.sess.dt.year).agg(lambda s: f"{s.iloc[0]}..{s.iloc[-1]} ({len(s)})").to_string())
early = df[df.end_ny != "17:00"]
print("sessions NOT closing at 17:00 NY:", len(early))
print(early.to_string(max_rows=60))
