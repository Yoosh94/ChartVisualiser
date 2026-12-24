"""R-multiple distribution for short+long range breakout strategies."""
import pandas as pd, numpy as np, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')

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

def run_strategy(rstart, rend, direction):
    out = {}
    for sd_id, grp in data.groupby('sd', sort=False):
        grp = grp.sort_values('jst_min')
        jst = grp['jst_min'].values.astype(float)
        opens = grp['open'].values.astype(float)
        highs = grp['high'].values.astype(float)
        lows = grp['low'].values.astype(float)
        closes = grp['close'].values.astype(float)
        
        rmask = (jst >= rstart) & (jst < rend)
        if rmask.sum() < 5: continue
        rhi = float(highs[rmask].max())
        rlo = float(lows[rmask].min())
        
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
            
            for tg, sl in [(2.0,1.0), (1.5,0.5), (3.0,0.5)]:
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
                out.setdefault((tg,sl),[]).append(pnl)
        else:
            hit = np.where(pl <= rlo)[0]
            if len(hit) == 0: continue
            ei = int(hit[0])
            entry_px = rlo
            pe_h, pe_l, pe_c = ph[ei:], pl[ei:], pc[ei:]
            pe_n = len(pe_h)
            
            for tg, sl in [(2.0,1.0), (1.5,0.5), (3.0,0.5)]:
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
                out.setdefault((tg,sl),[]).append(pnl)
    return out

# Run
cfg = {
    'Short 07-09': (7*60, 9*60, -1),
    'Long 08-09': (8*60, 9*60, 1),
}

results = {}
for name, (rs, re, d) in cfg.items():
    results[name] = run_strategy(rs, re, d)
    print(f'{name}: done')

# ─── DISTRIBUTION REPORT ────────────────────────────────────────────
print(f'\n{"="*120}')
print(f'R-MULTIPLE DISTRIBUTION — Short + Long Combined')
print(f'{"="*120}')

pairs = [(2.0,1.0), (1.5,0.5), (3.0,0.5)]

for tg, sl in pairs:
    combined = results['Short 07-09'].get((tg,sl),[]) + results['Long 08-09'].get((tg,sl),[])
    arr = np.array(combined)
    n = len(arr)
    wr = (arr > 0).sum() / n * 100
    print(f'\ntg={tg:>3.1f}% sl={sl:>3.1f}%  |  T={n}  WR={wr:.1f}%  avg={arr.mean():+.3f}R  tot={arr.sum():+.1f}R')
    print(f'{"-"*120}')
    
    # Buckets: -1, -0.5 to -1, -0.5 to 0, 0 to 0.25, 0.25 to 0.5, 0.5 to 1, 1 to 2, 2 to 3, 3 to 4, 4 to 5, 5+
    # Using R units
    edges = [-float('inf'), -1.0, -0.5, 0.0, 0.25, 0.5, 1.0, 2.0, 3.0, 4.0, 5.0, float('inf')]
    labels = ['<-1R','-1 to -0.5','-0.5 to 0','0 to 0.25','0.25 to 0.5','0.5 to 1','1 to 2','2 to 3','3 to 4','4 to 5','5+']
    
    for i in range(len(labels)):
        mask = (arr > edges[i]) if i == 0 else ((arr > edges[i]) & (arr <= edges[i+1]))
        # For first and last, handle differently
        if i == 0:
            mask = arr < edges[1]
        elif i == len(labels)-1:
            mask = arr > edges[i]
        else:
            mask = (arr > edges[i]) & (arr <= edges[i+1])
        cnt = mask.sum()
        if cnt > 0:
            sub = arr[mask]
            pct = cnt / n * 100
            cum_pnl = sub.sum()
            print(f'  {labels[i]:>14s}: {cnt:>5d} ({pct:>5.1f}%)  contrib={cum_pnl:>+7.1f}R avg={sub.mean():>+7.3f}R')
    
    # Also show: if we capped winners at X
    print(f'\n  What if we took profit early (cap winners at X R):')
    for cap in [0.25, 0.5, 1.0, 2.0]:
        capped = np.where(arr > cap, cap, arr)
        print(f'    Cap at +{cap:>3.1f}R: total becomes {capped.sum():>+7.1f}R (vs {arr.sum():>+7.1f}R)  WR unchanged')
