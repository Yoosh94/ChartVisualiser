import sys, os
sys.stdout.reconfigure(line_buffering=True)
import pandas as pd, numpy as np, time
from pathlib import Path
from datetime import timedelta
from itertools import product

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')

print('Loading...', flush=True)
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
data['jst_hour'] = data['jst'].dt.hour
data['jst_min'] = data['jst'].dt.hour * 60 + data['jst'].dt.minute
data['jst_date'] = data['jst'].dt.date
data['session_date'] = data['jst_date']
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)

sessions = {}
for sd, grp in data.groupby('session_date'):
    sessions[sd] = grp.sort_values('jst').reset_index(drop=True)

wf = pd.read_excel(OUT / 'jp225_waterfall_analysis.xlsx', sheet_name='Waterfall Days')
wf_dates = [pd.to_datetime(d).date() for d in wf['Date']]
print(str(len(wf_dates)) + ' WF dates, ' + str(len(sessions)) + ' sessions', flush=True)

T07,T09,T10,T12,T15 = 420,540,600,720,900

entry_rules = ['break_2h_low','break_3h_low','break_5h_low','entry_at_12','entry_at_15']
exit_rules  = ['time_21','time_00','time_03','time_06','trail_03','trail_05','trail_10']
sl_rules    = ['sl_1pct','sl_2pct','sl_3pct','sl_high']

all_trades = []
slow_dates = []

for day_idx, sd in enumerate(wf_dates):
    t0 = time.time()
    sc = sessions.get(sd)
    if sc is None:
        print('  day ' + str(day_idx) + ' ' + str(sd) + ': NO SESSION', flush=True)
        continue
    
    entries = {}
    e2 = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(e2)>0:
        s=e2['low'].min()
        tr=sc[(sc['jst_min']>=T09)&(sc['low']<s)]
        if len(tr)>0: entries['break_2h_low']=(tr.index[0], sc.loc[tr.index[0],'close'])
    e3 = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T10)]
    if len(e3)>0:
        s=e3['low'].min()
        tr=sc[(sc['jst_min']>=T10)&(sc['low']<s)]
        if len(tr)>0: entries['break_3h_low']=(tr.index[0], sc.loc[tr.index[0],'close'])
    e5 = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T12)]
    if len(e5)>0:
        s=e5['low'].min()
        tr=sc[(sc['jst_min']>=T12)&(sc['low']<s)]
        if len(tr)>0: entries['break_5h_low']=(tr.index[0], sc.loc[tr.index[0],'close'])
    e12 = sc[sc['jst_min']>=T12]
    if len(e12)>0: entries['entry_at_12']=(e12.index[0], sc.loc[e12.index[0],'close'])
    e15 = sc[sc['jst_min']>=T15]
    if len(e15)>0: entries['entry_at_15']=(e15.index[0], sc.loc[e15.index[0],'close'])
    
    if len(entries) == 0: continue
    
    trades_this = 0
    for er, xr, sr in product(entry_rules, exit_rules, sl_rules):
        ei = entries.get(er)
        if ei is None: continue
        eidx, ep = ei
        candles = sc.iloc[eidx+1:]
        if len(candles)==0: continue
        
        if sr=='sl_1pct': stop=ep*1.01
        elif sr=='sl_2pct': stop=ep*1.02
        elif sr=='sl_3pct': stop=ep*1.03
        elif sr=='sl_high': stop=sc.loc[:eidx,'high'].max()*1.001
        else: stop=None
        
        exit_min_val={'time_21':1260,'time_00':1440,'time_03':1620,'time_06':1800}.get(xr)
        trail_val={'trail_03':0.3,'trail_05':0.5,'trail_10':1.0}.get(xr)
        midnight=sc.loc[eidx,'jst'].replace(hour=0,minute=0,second=0)
        
        lo=ep; hi=ep; found=False; xprice=None; xtime=None; reason='?'
        pnl_val=0; mfe_val=0; mae_val=0
        
        for idx in candles.index:
            r=candles.loc[idx]
            lo=min(lo,r['low']); hi=max(hi,r['high'])
            if stop and r['high']>=stop:
                xprice=stop; xtime=r['jst']; reason='stop'
                pnl_val=(ep-stop)/ep*100; mfe_val=(lo-ep)/ep*-100; mae_val=(hi-ep)/ep*100
                found=True; break
            if exit_min_val is not None:
                if (r['jst']-midnight).total_seconds()/60>=exit_min_val:
                    xprice=r['low']; xtime=r['jst']; reason='exit_time'
                    pnl_val=(ep-r['low'])/ep*100; mfe_val=(lo-ep)/ep*-100; mae_val=(hi-ep)/ep*100
                    found=True; break
            if trail_val is not None:
                if (r['high']-lo)/lo*100>=trail_val:
                    xprice=lo; xtime=r['jst']; reason='trail'
                    pnl_val=(ep-lo)/ep*100; mfe_val=pnl_val; mae_val=(hi-ep)/ep*100
                    found=True; break
        if not found:
            last=candles.iloc[-1]
            pnl_val=(ep-last['close'])/ep*100
            mfe_val=(lo-ep)/ep*-100; mae_val=(hi-ep)/ep*100
            xtime=last['jst']; reason='close'
        
        dur=(xtime-sc.loc[eidx,'jst']).total_seconds()/3600
        all_trades.append({
            'sd':sd,'er':er,'xr':xr,'sr':sr,
            'et':sc.loc[eidx,'jst'],'ep':round(ep,1),
            'xt':xtime,'xp':round(xprice,1) if xprice else 0,
            'xr2':reason,'pnl':round(pnl_val,2),
            'mfe':round(mfe_val,2),'mae':round(mae_val,2),'dur':round(dur,1)
        })
        trades_this += 1
    
    elapsed = time.time()-t0
    if elapsed > 0.5 or day_idx%50 == 0:
        print('  day ' + str(day_idx) + ' ' + str(sd) + ': ' + str(len(sc)) + ' candles, ' + str(trades_this) + ' trades, ' + f'{elapsed:.2f}s', flush=True)
    if elapsed > 2:
        slow_dates.append((sd, elapsed))

print('\nSLOW DATES (>2s):', flush=True)
for sd, el in slow_dates:
    sc = sessions.get(sd)
    print('  ' + str(sd) + ': ' + f'{el:.2f}s' + ' candles=' + str(len(sc)), flush=True)

print('\nTotal trades: ' + str(len(all_trades)), flush=True)

# Save to CSV
df_trades = pd.DataFrame(all_trades)
df_trades.to_csv(OUT / 'jp225_backtest_trades_raw.csv', index=False)
print('Saved to jp225_backtest_trades_raw.csv', flush=True)

# Aggregate
agg = df_trades.groupby(['er','xr','sr']).agg(
    total_trades=('pnl','count'),
    wins=('pnl', lambda x: (x>0).sum()),
    win_rate=('pnl', lambda x: round((x>0).sum()/len(x)*100,1)),
    avg_pnl=('pnl','mean'),
    total_pnl=('pnl','sum'),
).reset_index()

agg['avg_pnl'] = agg['avg_pnl'].round(2)
agg['total_pnl'] = agg['total_pnl'].round(1)

agg = agg.sort_values('total_pnl', ascending=False)
agg.to_csv(OUT / 'jp225_backtest_aggregated.csv', index=False)

print('\nTOP 20 BY WIN RATE (min 5 trades):', flush=True)
top_wr = agg[(agg['total_trades']>=5)].sort_values('win_rate', ascending=False).head(20)
for _, r in top_wr.iterrows():
    print('  ' + str(r['er']) + ' / ' + str(r['xr']) + ' / ' + str(r['sr']) + ': ' + str(r['total_trades']) + ' trades, win ' + str(r['win_rate']) + '%, avg ' + str(r['avg_pnl']) + '%, total ' + str(r['total_pnl']) + '%', flush=True)

print('\nTOP 20 BY AVG PNL (min 5 trades):', flush=True)
top_pnl = agg[(agg['total_trades']>=5)].sort_values('avg_pnl', ascending=False).head(20)
for _, r in top_pnl.iterrows():
    print('  ' + str(r['er']) + ' / ' + str(r['xr']) + ' / ' + str(r['sr']) + ': ' + str(r['total_trades']) + ' trades, avg ' + str(r['avg_pnl']) + '%, win ' + str(r['win_rate']) + '%', flush=True)

print('\nDONE', flush=True)
