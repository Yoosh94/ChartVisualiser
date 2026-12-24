"""
Clean short+long range breakout backtest — NO look-ahead, no future data.
Short: 07:00-09:00 JST range, break below low
Long:  08:00-09:00 JST range, break above high
"""
import pandas as pd, numpy as np, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
t0 = __import__('time').time()

dfs = []
for y in range(2020, 2027):
    p = DATA / f'{y}.csv'
    if p.exists():
        df = pd.read_csv(p, parse_dates=['Date'])
        df.columns = ['time','open','high','low','close','volume']
        df['time'] = pd.to_datetime(df['time'], utc=True)
        dfs.append(df)
data = pd.concat(dfs, ignore_index=True).sort_values('time').reset_index(drop=True)
data['jst'] = data['time'] + timedelta(hours=9)
data['jst_min'] = data['jst'].dt.hour * 60 + data['jst'].dt.minute
data['jst_date'] = data['jst'].dt.date
data['sd'] = data['jst_date'].astype(object)
data.loc[data['jst'].dt.hour < 7, 'sd'] = data['jst_date'] - timedelta(days=1)

print(f'Data: {len(data)} rows, {data["sd"].nunique()} sessions in {__import__("time").time()-t0:.1f}s', flush=True)

# ─── EXIT CONFIGS ───────────────────────────────────────────────────
exits = [
    (0.5, 0.5), (1.0, 0.5), (1.5, 0.5), (2.0, 0.5), (3.0, 0.5),
    (1.0, 1.0), (2.0, 1.0), (3.0, 1.0),
    (0.5, 0.3), (1.0, 0.3),
]

def run_strategy(rstart, rend, direction):
    """Process all sessions for one range + direction, return trade PnL arrays for each exit config."""
    # Per exit config: collect trade PnLs
    out = {e: [] for e in exits}
    
    # Group data by session, iterate
    for sd_id, grp in data.groupby('sd', sort=False):
        grp = grp.sort_values('jst_min')
        jst = grp['jst_min'].values.astype(float)
        opens = grp['open'].values.astype(float)
        highs = grp['high'].values.astype(float)
        lows = grp['low'].values.astype(float)
        closes = grp['close'].values.astype(float)
        
        # Range mask
        rmask = (jst >= rstart) & (jst < rend)
        if rmask.sum() < 5: continue
        rhi = float(highs[rmask].max())
        rlo = float(lows[rmask].min())
        
        # Post-range data
        post_mask = jst >= rend
        if post_mask.sum() < 5: continue
        
        ph = highs[post_mask]; pl = lows[post_mask]; pc = closes[post_mask]
        
        if direction == 1:  # long
            hit = np.where(ph >= rhi)[0]
            if len(hit) == 0: continue
            ei = int(hit[0])
            entry_px = rhi
            pe_h, pe_l, pe_c = ph[ei:], pl[ei:], pc[ei:]
            pe_n = len(pe_h)
            
            for tg, sl in exits:
                tgt_px = rhi + (tg / 100) * rhi
                sl_px  = rhi - (sl / 100) * rhi
                
                xi = pe_n - 1; reason = 'close'
                si = np.where(pe_l <= sl_px)[0]
                if len(si) > 0 and si[0] < xi: xi = si[0]; reason = 'stop'
                ti = np.where(pe_h >= tgt_px)[0]
                if len(ti) > 0 and ti[0] < xi: xi = ti[0]; reason = 'target'
                
                if reason == 'target':
                    pnl = (tgt_px - entry_px) / (entry_px - sl_px) * sl
                elif reason == 'stop':
                    pnl = -sl
                else:
                    pnl = (pe_c[min(xi, pe_n-1)] - entry_px) / (entry_px - sl_px) * sl
                out[(tg, sl)].append(pnl)
                
        else:  # short
            hit = np.where(pl <= rlo)[0]
            if len(hit) == 0: continue
            ei = int(hit[0])
            entry_px = rlo
            pe_h, pe_l, pe_c = ph[ei:], pl[ei:], pc[ei:]
            pe_n = len(pe_h)
            
            for tg, sl in exits:
                tgt_px = rlo - (tg / 100) * rlo
                sl_px  = rlo + (sl / 100) * rlo
                
                xi = pe_n - 1; reason = 'close'
                si = np.where(pe_h >= sl_px)[0]
                if len(si) > 0 and si[0] < xi: xi = si[0]; reason = 'stop'
                ti = np.where(pe_l <= tgt_px)[0]
                if len(ti) > 0 and ti[0] < xi: xi = ti[0]; reason = 'target'
                
                if reason == 'target':
                    pnl = (entry_px - tgt_px) / (sl_px - entry_px) * sl
                elif reason == 'stop':
                    pnl = -sl
                else:
                    pnl = (entry_px - pe_c[min(xi, pe_n-1)]) / (sl_px - entry_px) * sl
                out[(tg, sl)].append(pnl)
    
    return out

# Run both strategies
print('Running Short 07-09...', flush=True)
short = run_strategy(7*60, 9*60, -1)
print(f'  Done ({__import__("time").time()-t0:.1f}s)', flush=True)

print('Running Long 08-09...', flush=True)
long_ = run_strategy(8*60, 9*60, 1)
print(f'  Done ({__import__("time").time()-t0:.1f}s)', flush=True)

# ─── REPORT ─────────────────────────────────────────────────────────
print(f'\n{"="*90}')
print(f'SHORT 07:00-09:00  |  LONG 08:00-09:00')
print(f'{"="*90}')
print(f'{"tg":>4s} {"sl":>4s} | {"Short T":>6s} {"WR":>5s} {"avgR":>6s} {"totR":>8s} | {"Long T":>6s} {"WR":>5s} {"avgR":>6s} {"totR":>8s}')
print(f'{"-"*4} {"-"*4} | {"-"*6} {"-"*5} {"-"*6} {"-"*8} | {"-"*6} {"-"*5} {"-"*6} {"-"*8}')

rows = []
for tg, sl in exits:
    a = np.array(short[(tg,sl)])
    b = np.array(long_[(tg,sl)])
    if len(a) > 0 and len(b) > 0:
        rows.append((tg, sl, len(a), a.mean()*100, a.sum(),
                     len(b), b.mean()*100, b.sum()))
        wa = (a > 0).sum() / len(a) * 100
        wb = (b > 0).sum() / len(b) * 100
        print(f'{tg:>3.1f}% {sl:>3.1f}% | {len(a):>6d} {wa:>5.1f}% {a.mean():>+6.3f}R {a.sum():>+8.1f}R '
              f'| {len(b):>6d} {wb:>5.1f}% {b.mean():>+6.3f}R {b.sum():>+8.1f}R')

print(f'\n{"="*90}')
print(f'SHORT + LONG COMBINED (1 trade/day — first trigger wins)')
print(f'{"="*90}')
for tg, sl in exits:
    a = np.array(short[(tg,sl)])
    b = np.array(long_[(tg,sl)])
    all_trades = np.concatenate([a, b])
    print(f'  tg={tg:>3.1f}% sl={sl:>3.1f}% -> {len(all_trades):>5d} trades '
          f'WR={(all_trades>0).sum()/len(all_trades)*100:>5.1f}% '
          f'avg={all_trades.mean():>+7.3f}R tot={all_trades.sum():>+8.1f}R')

print(f'\nDone in {__import__("time").time()-t0:.1f}s')
