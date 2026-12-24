"""Analyze what losing trades have in common."""
import pandas as pd, numpy as np
from pathlib import Path

df = pd.read_csv(Path(__file__).parent / 'tradebook_trailschedule_5R.csv')
df['entry_time'] = pd.to_datetime(df['entry_time'])
df['exit_time'] = pd.to_datetime(df['exit_time'])

losses = df[df['pnl_5r'] <= 0].copy()
wins = df[df['pnl_5r'] > 0].copy()

print(f"Total: {len(df)} | Wins: {len(wins)} ({len(wins)/len(df)*100:.1f}%) | Losses: {len(losses)} ({len(losses)/len(df)*100:.1f}%)")
print()

# 1. CANDLE SIZE
print("=" * 70)
print("1. CANDLE SIZE (candle_pct = trigger candle range %)")
print("=" * 70)
print(f"{'Metric':<30s} {'Wins':>12s} {'Losses':>12s} {'All':>12s}")
print(f"{'Count':<30s} {len(wins):>12d} {len(losses):>12d} {len(df):>12d}")
print(f"{'Mean candle_pct':<30s} {wins['candle_pct'].mean():>12.4f} {losses['candle_pct'].mean():>12.4f} {df['candle_pct'].mean():>12.4f}")
print(f"{'Median candle_pct':<30s} {wins['candle_pct'].median():>12.4f} {losses['candle_pct'].median():>12.4f} {df['candle_pct'].median():>12.4f}")
print(f"{'Std candle_pct':<30s} {wins['candle_pct'].std():>12.4f} {losses['candle_pct'].std():>12.4f} {df['candle_pct'].std():>12.4f}")

print("\nBy candle_pct quartile:")
df['pct_q'] = pd.qcut(df['candle_pct'], 4, labels=['Q1(small)', 'Q2', 'Q3', 'Q4(large)'])
for label, sub in df.groupby('pct_q', sort=False):
    w = (sub['pnl_5r'] > 0).sum()
    print(f"  {label}: {len(sub):>4d} trades, WR={w/len(sub)*100:>5.1f}%, "
          f"loss_med_candle={sub[sub['pnl_5r']<=0]['candle_pct'].median():>.4f}, "
          f"win_med_candle={sub[sub['pnl_5r']>0]['candle_pct'].median():>.4f}")

# 2. ENTRY TIME
print("\n" + "=" * 70)
print("2. ENTRY HOUR (JST)")
print("=" * 70)
for hr in range(9, 24):
    sub = df[df['trigger_hr'].astype(int) == hr]
    if len(sub) == 0: continue
    w = (sub['pnl_5r'] > 0).sum()
    sub_loss = sub[sub['pnl_5r'] <= 0]
    med_hold = sub_loss['mins_in_trade'].median() if len(sub_loss) > 0 else 0
    print(f"  hr {hr:>2d}: {len(sub):>4d} trades | WR={w/len(sub)*100:>5.1f}% | "
          f"loss_med_hold={med_hold:>4.0f}m | loss_med_candle={sub_loss['candle_pct'].median():>.4f}" if len(sub_loss) > 0 else "")

# 3. DISTANCE FROM EMA
print("\n" + "=" * 70)
print("3. DISTANCE FROM 10 EMA")
print("=" * 70)
print(f"{'Metric':<35s} {'Wins':>12s} {'Losses':>12s} {'All':>12s}")
print(f"{'Mean low_to_ema':<35s} {wins['low_to_ema'].mean():>12.2f} {losses['low_to_ema'].mean():>12.2f} {df['low_to_ema'].mean():>12.2f}")
print(f"{'Median low_to_ema':<35s} {wins['low_to_ema'].median():>12.2f} {losses['low_to_ema'].median():>12.2f} {df['low_to_ema'].median():>12.2f}")
print(f"{'Mean entry_to_ema':<35s} {wins['entry_to_ema'].mean():>12.2f} {losses['entry_to_ema'].mean():>12.2f} {df['entry_to_ema'].mean():>12.2f}")
print(f"{'Median entry_to_ema':<35s} {wins['entry_to_ema'].median():>12.2f} {losses['entry_to_ema'].median():>12.2f} {df['entry_to_ema'].median():>12.2f}")

# entry_to_ema relative to R (how many R above EMA?)
wins['entry_ema_r'] = wins['entry_to_ema'] / wins['R']
losses['entry_ema_r'] = losses['entry_to_ema'] / losses['R']
print(f"{'Mean entry_to_ema/R':<35s} {wins['entry_ema_r'].mean():>12.2f} {losses['entry_ema_r'].mean():>12.2f}")
print(f"{'Median entry_to_ema/R':<35s} {wins['entry_ema_r'].median():>12.2f} {losses['entry_ema_r'].median():>12.2f}")

print("\nBy low_to_ema (how far low is below EMA, positive = below):")
for lbl, lo, hi in [('low far below EMA (<-5)', None, -5), ('low below EMA (-5 to 0)', -5, 0), ('low above EMA (0 to 5)', 0, 5), ('low far above EMA (>5)', 5, None)]:
    if lo is None:
        sub = df[df['low_to_ema'] < hi]
    elif hi is None:
        sub = df[df['low_to_ema'] >= lo]
    else:
        sub = df[(df['low_to_ema'] >= lo) & (df['low_to_ema'] < hi)]
    if len(sub) == 0: continue
    w = (sub['pnl_5r'] > 0).sum()
    print(f"  {lbl:<35s} {len(sub):>4d} trades | WR={w/len(sub)*100:>5.1f}% | "
          f"loss_med_candle={sub[sub['pnl_5r']<=0]['candle_pct'].median():>.4f}")

# How many losses had low_to_ema positive vs negative (low above vs below EMA)?
for desc, mask in [('low ABOVE EMA (low_to_ema < 0)', df['low_to_ema'] < 0),
                    ('low ON/BELOW EMA (low_to_ema >= 0)', df['low_to_ema'] >= 0)]:
    sub = df[mask]
    w = (sub['pnl_5r'] > 0).sum()
    print(f"  {desc:<45s} {len(sub):>4d} trades | WR={w/len(sub)*100:>5.1f}%")

# 4. TIME TO STOP OUT
print("\n" + "=" * 70)
print("4. TIME TO STOP OUT BY PNL LEVEL")
print("=" * 70)
for pnl_val in [-1.0, -0.7, -0.5, -0.2, 0.0]:
    sub = losses[losses['pnl_r'].round(1) == pnl_val]
    if len(sub) < 5: continue
    print(f"  pnl_r={pnl_val:+.1f}R ({len(sub):>4d} trades):")
    print(f"    mins:       med={sub['mins_in_trade'].median():.0f}, mean={sub['mins_in_trade'].mean():.0f}, [{sub['mins_in_trade'].min():.0f}-{sub['mins_in_trade'].max():.0f}]")
    print(f"    candle_pct: med={sub['candle_pct'].median():.4f}, mean={sub['candle_pct'].mean():.4f}")
    print(f"    entry_hr:   med={sub['trigger_hr'].median():.1f}, mean={sub['trigger_hr'].mean():.1f}")
    print(f"    low_to_ema: med={sub['low_to_ema'].median():.2f}, mean={sub['low_to_ema'].mean():.2f}")

# 5. LOSSES THAT LASTED LONG vs SHORT
print("\n" + "=" * 70)
print("5. FAST vs SLOW LOSSES")
print("=" * 70)
fast_loss = losses[losses['mins_in_trade'] < 21]  # died before first schedule update
slow_loss = losses[losses['mins_in_trade'] >= 21]
print(f"{'':<25s} {'Fast (<21m)':>15s} {'Slow (>=21m)':>15s}")
print(f"{'Count':<25s} {len(fast_loss):>15d} {len(slow_loss):>15d}")
print(f"{'Avg PnL':<25s} {fast_loss['pnl_r'].mean():>+15.2f} {slow_loss['pnl_r'].mean():>+15.2f}")
print(f"{'Med candle_pct':<25s} {fast_loss['candle_pct'].median():>15.4f} {slow_loss['candle_pct'].median():>15.4f}")
print(f"{'Med low_to_ema':<25s} {fast_loss['low_to_ema'].median():>15.2f} {slow_loss['low_to_ema'].median():>15.2f}")
print(f"{'Med entry_hr':<25s} {fast_loss['trigger_hr'].median():>15.1f} {slow_loss['trigger_hr'].median():>15.1f}")
print(f"{'touched_ema=True':<25s} {(fast_loss['touched_ema']==True).sum():>15d} {(slow_loss['touched_ema']==True).sum():>15d}")

# What percentage of fast losses are at -1R?
fast_neg1 = (fast_loss['pnl_r'].round(1) == -1.0).sum()
print(f"\nFast losses at -1.0R: {fast_neg1}/{len(fast_loss)} ({fast_neg1/len(fast_loss)*100:.1f}%)")

# 6. COMBINED: best/worst conditions
print("\n" + "=" * 70)
print("6. BEST vs WORST CONDITIONS")
print("=" * 70)
# Worst: small candle, far from EMA, after 15:00
mask_worst = (df['candle_pct'] < df['candle_pct'].median()) & (df['entry_to_ema'] > df['entry_to_ema'].median()) & (df['trigger_hr'] >= 15)
mask_best = (df['candle_pct'] >= df['candle_pct'].median()) & (df['entry_to_ema'] <= df['entry_to_ema'].median()) & (df['trigger_hr'] < 15)
for lbl, mask in [('Worst (small candle, far EMA, after 15)', mask_worst),
                  ('Best (large candle, close EMA, before 15)', mask_best)]:
    sub = df[mask]
    if len(sub) == 0: continue
    w = (sub['pnl_5r'] > 0).sum()
    print(f"  {lbl:<50s} {len(sub):>4d} trades | WR={w/len(sub)*100:>5.1f}% | Avg={sub['pnl_5r'].mean():>+7.2f}R")

# 7. TOUCHED EMA BREAKDOWN
print("\n" + "=" * 70)
print("7. TOUCHED EMA BREAKDOWN")
print("=" * 70)
for touched in [True, False]:
    sub = df[df['touched_ema'] == touched]
    sub_loss = sub[sub['pnl_5r'] <= 0]
    sub_win = sub[sub['pnl_5r'] > 0]
    w = len(sub_win)
    print(f"  touched_ema={touched}: {len(sub):>4d} trades | WR={w/len(sub)*100:>5.1f}%")
    print(f"    med candle_pct:  loss={sub_loss['candle_pct'].median():.4f} vs win={sub_win['candle_pct'].median():.4f}")
    print(f"    med low_to_ema:  loss={sub_loss['low_to_ema'].median():.2f} vs win={sub_win['low_to_ema'].median():.2f}")
    print(f"    med entry_hr:    loss={sub_loss['trigger_hr'].median():.1f} vs win={sub_win['trigger_hr'].median():.1f}")
    print(f"    med mins_held:   loss={sub_loss['mins_in_trade'].median():.0f} vs win={sub_win['mins_in_trade'].median():.0f}")

# 8. DOES CROSSING BELOW EMA CHANGE THINGS?
print("\n" + "=" * 70)
print("8. TRADES WHERE LOW CROSSED BELOW EMA (low_to_ema < 0) vs NOT")
print("=" * 70)
for lbl, mask in [('Below EMA (low_to_ema < 0)', df['low_to_ema'] < 0),
                  ('At or above EMA (low_to_ema >= 0)', df['low_to_ema'] >= 0)]:
    sub = df[mask]
    w = (sub['pnl_5r'] > 0).sum()
    sub_loss = sub[sub['pnl_5r'] <= 0]
    print(f"  {lbl:<40s} {len(sub):>4d} trades | WR={w/len(sub)*100:>5.1f}% | "
          f"loss_med_mins={sub_loss['mins_in_trade'].median():.0f}m | loss_med_candle={sub_loss['candle_pct'].median():.4f}")

# 9. R VALUE (distance from high to low in points)
print("\n" + "=" * 70)
print("9. R VALUE (high-low range of trigger candle)")
print("=" * 70)
df['R_bin'] = pd.qcut(df['R'], 4, labels=['Q1(small)', 'Q2', 'Q3', 'Q4(large)'])
for label, sub in df.groupby('R_bin', sort=False):
    w = (sub['pnl_5r'] > 0).sum()
    sub_loss = sub[sub['pnl_5r'] <= 0]
    print(f"  {label:<20s} {len(sub):>4d} trades | WR={w/len(sub)*100:>5.1f}% | "
          f"loss_med_mins={sub_loss['mins_in_trade'].median():.0f}m")
