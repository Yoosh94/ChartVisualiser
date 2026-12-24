# Candidate-filter audit (`verify`, phase 2)

## Verdict: all three filters PASS. No lookahead, no definition slip

I re-derived each filter from the raw Dukascopy CSVs (`agents/verify/features_check.py`). The code
shares nothing with the owning agents or `engine.py`:

- my own bar, EMA and ATR code;
- swings, order blocks and kills written as plain loops from the reports' text;
- every "known at the signal close" test done on timestamps (signal close = `sig_ts + 180 s`),
  never on 1m row numbers.

It matches the feature tables **exactly** in a stratified sample of 300 trades and on **all 109,297
trades**. The sample drew 10 trades per stratum in every mode × direction cell. Strata: Monday
sessions, fills 06:00–06:15 London, fills 23:00–23:15 London, GMT, BST.

| Filter | Result | Sample (300) | Full universe | Would a lookahead variant have been caught? |
|---|---|---|---|---|
| zones `zone_ob_30_room_R` (open air = ≥ 10) | **PASS** | 100% | 0 mismatches (max \|Δ\| 5.7e-12) | Yes. Zone usable from its break-of-structure (BOS) bar's open: 688 trades change. Dead from its kill bar's open: 2,731. Kills ignored: 75,527. |
| levels `lvl_ny_DO` (touch = bounce/sweep/reclaim) | **PASS** | 100% | 0 mismatches (all 6 categories) | Yes. Window extended to the fill bar: 4,250 trades change. |
| trend `trend_30_slope_align` | **PASS** | 100% | 0 mismatches (align, `slope_atr` to 6e-8, J's open time identical) | Yes. J taken at the fill: align changes on 517 trades. Still-forming 30m bar used: 11,863. |

Nothing needs fixing. The one definitional ambiguity found (zones, below) is not lookahead and moves
7 default-view trades.

## 1. zones: `zone_ob_30_room_R` — PASS

**Checked, answering the lead's points:**

- **Creation at the BOS bar's close.**
  - A 30m swing high (h ≥ the 2 bars before, > the 2 after) is known at the close of p+2.
  - BOS = the first later 30m close above the current swing (the swing confirmed before that bar
    closes).
  - The OB is the last bearish candle between the swing and the move's low, which is always
    before the BOS bar.
  - `created_ts` = the BOS bar's close.
  - My bar-by-bar rebuild reproduces all **6,688** zones exactly: side, creation time, top,
    bottom, kill time. Supply zones are the mirror image.
- **Kill times.** The close of the first later 30m bar that closes beyond the far edge (below the
  bottom for demand, above the top for supply). Identical on every zone. There is no other expiry,
  so very old zones persist: a supply OB from 2022-04-25 was still alive in January 2023.
- **"Live".** `created_ts ≤ signal close < killed_ts`. Edge cases:
  - 56 trades have an opposing zone whose BOS bar closes at the same instant as the 3m signal bar.
    It is counted, which is correct because it is visible at that moment.
  - 11 trades have one created between the signal close and the fill. It is excluded.
  - 7 trades have one killed in that gap. It is still counted alive.
- **Entry and units.**
  - Room is measured from the **planned entry**, the signal candle's high for a long or low for a
    short (= `entry_level`), not the fill price or the signal close.
  - Only opposing zones whose far edge is beyond the entry count. Room = max(near edge − entry, 0),
    so an entry inside a zone gives 0.
  - Units are **planned candle_b10 risk**: entry − (signal low − 0.1·`atr_sig`) for a long, mirrored
    for a short. This differs from outcome R only on gap fills (1.2% of trades).
- **"No opposing zone at all"** is encoded as the cap **20.0**, not NaN or inf (0 NaN in the
  column). So "open air" (≥ 10) mixes two cases. In the IS default view (fixed, fills 06:00–10:00)
  that is 795 open-air trades:

  | Case | Trades |
  |---|---|
  | No alive opposing 30m OB beyond the entry at all | 74 |
  | Nearest opposing OB ≥ 10R away | 721 |

  Over the whole universe, 14.2% of trades sit at the cap and 28.5% are ≥ 10.

**Definitional ambiguity (not lookahead, immaterial).** Sometimes the BOS bar itself makes the
pullback's extreme: it spikes to a new low, then closes above the swing. The agent then includes it
in the "lowest low" search and takes the last bearish candle just before the BOS bar. My first,
literal reading excluded the BOS bar. Both use only bars up to the BOS close. The two readings:

- differ on 137 of 6,688 zones;
- change the room on 796 trades;
- flip the open-air flag on 112 trades, **7 of them in the default view**.

The agent's reading is arguably the more faithful one ("last down candle before the move that broke
structure").

Example: supply side, BOS bar 2020-02-06 14:30 GMT. The agent's OB is the 14:00 candle
(1561.785–1564.685); the literal reading gives the 12:30 candle (1564.228–1566.185).

**Worth knowing for the synthesis: this is not a stop-size artefact.** Because room is in R of a
small stop, open air leans toward small signal candles (median planned risk 0.84 vs 0.97 ATR). Yet
in IS the edge holds within every planned-risk quintile. E[TP1], open air vs rest (fixed /
candle_b10 / 06:00–10:00):

| Risk quintile | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Open air | +0.189 | +0.133 | +0.084 | +0.054 | +0.137 |
| Rest | −0.044 | −0.009 | +0.027 | −0.021 | −0.086 |

**Hand example.** `3m10-fixed-L-1673853300`, signal Mon 2023-01-16 07:12–07:15 GMT:

- entry 1915.645, planned risk 0.800;
- the nearest opposing zone alive at the signal close is the supply OB 1925.025–1928.735 (BOS
  closed 06:30 GMT that morning, killed 2023-01-19);
- distance 9.380 = **11.72R**, stored 11.720, so open air.
- The two supply OBs straddling the entry had been killed in 2020, so they don't count.

A second example, `3m10-trail-S-1579861980`, shows the same-instant rule. The demand OB
1557.545–1559.805 was created by the 30m bar closing 10:30 GMT, the same moment as the signal bar's
close. It is counted: 1.400 = 3.14R, stored 3.136.

## 2. levels: `lvl_ny_DO` — PASS

**Checked:**

- **The open.** DO is the open of the **first 1m bar of the signal's own NY session**: Sunday
  23:00 London for Monday sessions, 22:00 London in the US/UK DST-mismatch weeks, 23:00 otherwise.
  It is known from that bar's open.
  - Example `3m10-fixed-L-1579486920`: raw row 2020-01-19 23:00 UTC, open 1557.128 = DO.
  - Example `3m10-trail-S-1710249420`: the 2024-03-12 session opened Mon 22:00 GMT, DO 2182.008.
- **Window.** 3m bars from max(arm − 20, the bar after the session's first 3m bar) through `sig`,
  all closed at the signal close. The bar whose open *is* DO is excluded, so a signal on the
  session's first bar gets `none`.
- **Tolerance.** 0.10·`atr_sig`.
- **Classification** (long; shorts mirrored):
  - `opp` if DO > signal close;
  - otherwise `reclaim` if any window close < DO − tol;
  - else `sweep` if any low < DO − tol;
  - else `bounce` if any low ≤ DO + tol;
  - else `none`.

  This is exactly as documented, and all 6 categories match on every trade.

**Note, not a defect:** 77% of "touches" are reclaims, i.e. "price was on the other side of DO
within about an hour before the signal". Describe the filter that way rather than as a clean touch.

## 3. trend: `trend_30_slope_align` — PASS

**Checked:**

- **J** = the last 30m bar with open + 30 min ≤ `sig_ts` + 3 min. The forming 30m bar is never
  used. For the 11.4% of signals that close exactly on a 30m boundary, J is the bar that closed at
  that instant, which is legitimate.
- **Slope** = (EMA21[J] − EMA21[J−3]) / ATR14[J], with TradingView `ta.ema` (SMA seed) and Wilder
  ATR on 30m closes. The ±0.15 dead zone gives with / against / neutral relative to the trade
  direction. The warm-up at the data start (35 trades) is NaN, hence `neutral`.

My J is identical for all trades, `slope_atr` agrees to 6e-8 (float32 storage), and align has 0
mismatches.

**Example.** `3m10-fixed-S-1672858980`, signal closes 2023-01-04 19:03 GMT:

- the forming 19:00 bar is not used; J = the 18:30–19:00 bar;
- (1854.6041 − 1855.7318) / 4.3128 = −0.2615, stored −0.2615;
- short with a falling slope, so `with`.

## Reproduce

```
python agents/verify/features_check.py    # independent rebuild; sample + full-universe comparison
python agents/verify/features_probe.py    # fill-time variants, edge cases, open-air composition, hand examples
python agents/verify/features_probe2.py   # zone-timing variants (BOS open / kill open / no kills), examples
python agents/verify/zone_diff.py         # the 137-zone definitional difference (literal reading vs the agent)
```
