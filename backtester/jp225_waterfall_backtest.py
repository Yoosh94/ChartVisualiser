#!/usr/bin/env python3
"""
JP225 Waterfall Short Backtest — Optimized
Tests entry/exit/stop combos on clean-pattern waterfall days.
"""

import pandas as pd, numpy as np
from pathlib import Path
from datetime import timedelta
from itertools import product
import warnings; warnings.filterwarnings('ignore')

DATA_DIR = Path(r"C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA")
OUT = Path(r"C:\personalDev\ChartVisualiser\backtester\public")

# ─── Load ────────────────────────────────────────────────────────────────────
print('Loading 1-min data...')
dfs = []
for y in range(2020, 2027):
    p = DATA_DIR / f'{y}.csv'
    if not p.exists(): continue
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
print(f'  {len(data):,} candles')

# ─── Session cache ───────────────────────────────────────────────────────────
print('Building session cache...')
sessions = {}
for sd, grp in data.groupby('session_date'):
    sessions[sd] = grp.sort_values('jst').reset_index(drop=True)
print(f'  {len(sessions)} sessions')

# ─── Load waterfall dates ────────────────────────────────────────────────────
wf = pd.read_excel(OUT / 'jp225_waterfall_analysis.xlsx', sheet_name='Waterfall Days')
wf_dates = [pd.to_datetime(d).date() for d in wf['Date']]
print(f'  {len(wf_dates)} waterfall dates')

# ─── Entry trigger engine ────────────────────────────────────────────────────
def get_entry(session_candles):
    """Pre-compute all possible entry points for this session.
    Returns dict: rule -> (idx, price)"""
    sc = session_candles
    if len(sc) == 0: return {}
    result = {}

    # Time constants
    T07, T09, T10, T12, T15 = 7*60, 9*60, 10*60, 12*60, 15*60
    T06 = 6*60  # session end (next day)

    # break_2h_low: after 09:00, price < low of 07:00-09:00
    early_2 = sc[(sc['jst_min'] >= T07) & (sc['jst_min'] < T09)]
    if len(early_2) > 0:
        support = early_2['low'].min()
        trigger = sc[(sc['jst_min'] >= T09) & (sc['low'] < support)]
        if len(trigger) > 0: result['break_2h_low'] = (trigger.index[0], sc.loc[trigger.index[0], 'close'])

    # break_3h_low: after 10:00, price < low of 07:00-10:00
    early_3 = sc[(sc['jst_min'] >= T07) & (sc['jst_min'] < T10)]
    if len(early_3) > 0:
        support = early_3['low'].min()
        trigger = sc[(sc['jst_min'] >= T10) & (sc['low'] < support)]
        if len(trigger) > 0: result['break_3h_low'] = (trigger.index[0], sc.loc[trigger.index[0], 'close'])

    # break_5h_low: after 12:00, price < low of 07:00-12:00
    early_5 = sc[(sc['jst_min'] >= T07) & (sc['jst_min'] < T12)]
    if len(early_5) > 0:
        support = early_5['low'].min()
        trigger = sc[(sc['jst_min'] >= T12) & (sc['low'] < support)]
        if len(trigger) > 0: result['break_5h_low'] = (trigger.index[0], sc.loc[trigger.index[0], 'close'])

    # entry_at_12
    entry12 = sc[sc['jst_min'] >= T12]
    if len(entry12) > 0: result['entry_at_12'] = (entry12.index[0], sc.loc[entry12.index[0], 'close'])

    # entry_at_15
    entry15 = sc[sc['jst_min'] >= T15]
    if len(entry15) > 0: result['entry_at_15'] = (entry15.index[0], sc.loc[entry15.index[0], 'close'])

    return result

# ─── Exit runner ─────────────────────────────────────────────────────────────
def run_exit(sc, entry_idx, entry_price, entry_jst, xrule, srule):
    """Run exit+stop rules, return (exit_idx, price, time, reason, pnl, mfe, mae)."""
    candles = sc.iloc[entry_idx+1:]
    if len(candles) == 0:
        return None, None, None, 'no_data', 0, 0, 0

    ep = entry_price

    # Stop price
    if srule == 'sl_1pct': stop = ep * 1.01
    elif srule == 'sl_2pct': stop = ep * 1.02
    elif srule == 'sl_3pct': stop = ep * 1.03
    elif srule == 'sl_high': stop = sc.loc[:entry_idx, 'high'].max() * 1.001
    else: stop = None

    # Exit time targets (minutes from entry-day midnight)
    exit_mins = {'time_21':21*60, 'time_00':24*60, 'time_03':27*60, 'time_06':30*60}
    exit_min = exit_mins.get(xrule, None)

    entry_day_midnight = entry_jst.replace(hour=0, minute=0, second=0, microsecond=0)

    lo = ep
    hi = ep
    trail_targets = {'trail_03':0.3, 'trail_05':0.5, 'trail_10':1.0}
    trail_pct = trail_targets.get(xrule, None)

    for idx in candles.index:
        r = candles.loc[idx]
        lo = min(lo, r['low'])
        hi = max(hi, r['high'])

        cur = r['jst']

        # Stop
        if stop is not None and r['high'] >= stop:
            pnl = (ep - stop) / ep * 100
            mfe = (lo - ep) / ep * -100
            mae = (hi - ep) / ep * 100
            return idx, stop, cur, 'stop', pnl, mfe, mae

        # Time exit
        if exit_min is not None:
            mins_since_entry_midnight = (cur - entry_day_midnight).total_seconds() / 60
            if mins_since_entry_midnight >= exit_min:
                pnl = (ep - r['low']) / ep * 100
                mfe = (lo - ep) / ep * -100
                mae = (hi - ep) / ep * 100
                return idx, r['low'], cur, 'exit_time', pnl, mfe, mae

        # Trail exit
        if trail_pct is not None:
            bounce = (r['high'] - lo) / lo * 100
            if bounce >= trail_pct:
                pnl = (ep - lo) / ep * 100
                mfe = pnl
                mae = (hi - ep) / ep * 100
                return idx, lo, cur, 'trail', pnl, mfe, mae

    # End of session
    last = candles.iloc[-1]
    pnl = (ep - last['close']) / ep * 100
    mfe = (lo - ep) / ep * -100
    mae = (hi - ep) / ep * 100
    return idx, last['close'], last['jst'], 'close', pnl, mfe, mae

# ─── Main backtest loop ─────────────────────────────────────────────────────
entry_rules = ['break_2h_low','break_3h_low','break_5h_low','entry_at_12','entry_at_15']
exit_rules  = ['time_21','time_00','time_03','time_06','trail_03','trail_05','trail_10']
sl_rules    = ['sl_1pct','sl_2pct','sl_3pct','sl_high']

print(f'Testing {len(entry_rules)}×{len(exit_rules)}×{len(sl_rules)} = {len(entry_rules)*len(exit_rules)*len(sl_rules)} scenarios...')

all_trades = []
day_count = 0

for sd in wf_dates:
    sc = sessions.get(sd, None)
    if sc is None:
        print(f'  WARNING: no session data for {sd}')
        continue
    entries = get_entry(sc)
    day_count += 1
    if day_count % 50 == 0: print(f'  processed {day_count}/{len(wf_dates)} days')

    for er, xr, sr in product(entry_rules, exit_rules, sl_rules):
        entry_info = entries.get(er, None)
        if entry_info is None: continue
        eidx, eprice = entry_info
        res = run_exit(sc, eidx, eprice, sc.loc[eidx, 'jst'], xr, sr)
        if res[0] is None: continue
        xidx, xprice, xtime, reason, pnl, mfe, mae = res
        duration = (xtime - sc.loc[eidx, 'jst']).total_seconds() / 3600
        all_trades.append(dict(
            session_date=sd, entry_rule=er, exit_rule=xr, stop_rule=sr,
            entry_time=sc.loc[eidx, 'jst'], entry_price=round(eprice,1),
            exit_time=xtime, exit_price=round(xprice,1), exit_reason=reason,
            pnl_pct=round(pnl,2), mfe_pct=round(mfe,2), mae_pct=round(mae,2),
            duration_h=round(duration,1)
        ))

print(f'\nTotal trades recorded: {len(all_trades)}')

# Save raw trades
df_trades = pd.DataFrame(all_trades)
df_trades.to_csv(OUT / 'jp225_backtest_trades_raw.csv', index=False)

# Aggregate per combo
agg = df_trades.groupby(['entry_rule','exit_rule','stop_rule']).agg(
    total_trades=('pnl_pct','count'),
    wins=('pnl_pct', lambda x: (x>0).sum()),
    losses=('pnl_pct', lambda x: (x<=0).sum()),
    win_rate=('pnl_pct', lambda x: round((x>0).sum()/len(x)*100, 1)),
    avg_pnl=('pnl_pct','mean'),
    med_pnl=('pnl_pct','median'),
    total_pnl=('pnl_pct','sum'),
    avg_mfe=('mfe_pct','mean'),
    avg_mae=('mae_pct','mean'),
    avg_duration=('duration_h','mean'),
    max_win=('pnl_pct','max'),
    max_loss=('pnl_pct','min')
).reset_index()

agg['avg_pnl'] = agg['avg_pnl'].round(2)
agg['med_pnl'] = agg['med_pnl'].round(2)
agg['total_pnl'] = agg['total_pnl'].round(1)
agg['avg_mfe'] = agg['avg_mfe'].round(2)
agg['avg_mae'] = agg['avg_mae'].round(2)
agg['avg_duration'] = agg['avg_duration'].round(1)

agg.to_csv(OUT / 'jp225_backtest_aggregated.csv', index=False)
print(f'Aggregated saved ({len(agg)} combos)')

# ─── Print top results ────────────────────────────────────────────────────
print('\n' + '='*100)
print('TOP 20 BY TOTAL PNL (min 5 trades)')
print('='*100)
top = agg[agg['total_trades']>=5].sort_values('total_pnl', ascending=False).head(20)
print(top[['entry_rule','exit_rule','stop_rule','total_trades','total_pnl','avg_pnl','win_rate','avg_duration']].to_string(index=False))

print('\n' + '='*100)
print('TOP 20 BY WIN RATE (min 5 trades)')
print('='*100)
top2 = agg[agg['total_trades']>=5].sort_values('win_rate', ascending=False).head(20)
print(top2[['entry_rule','exit_rule','stop_rule','total_trades','win_rate','avg_pnl','total_pnl']].to_string(index=False))

print('\n' + '='*100)
print('TOP 20 BY AVG PNL (min 5 trades)')
print('='*100)
top3 = agg[agg['total_trades']>=5].sort_values('avg_pnl', ascending=False).head(20)
print(top3[['entry_rule','exit_rule','stop_rule','total_trades','avg_pnl','win_rate','total_pnl']].to_string(index=False))

# Also show bottom (worst)
print('\n' + '='*100)
print('BOTTOM 10 BY TOTAL PNL (min 5 trades)')
print('='*100)
bot = agg[agg['total_trades']>=5].sort_values('total_pnl', ascending=True).head(10)
print(bot[['entry_rule','exit_rule','stop_rule','total_trades','total_pnl','avg_pnl','win_rate']].to_string(index=False))

# Best single combo detail
print('\n' + '='*100)
print('BEST COMBO — TRADE DETAIL')
best_combo = agg[agg['total_trades']>=5].sort_values('total_pnl', ascending=False).iloc[0]
print(f'  Entry: {best_combo["entry_rule"]} | Exit: {best_combo["exit_rule"]} | Stop: {best_combo["stop_rule"]}')
best_trades = df_trades[
    (df_trades['entry_rule']==best_combo['entry_rule']) &
    (df_trades['exit_rule']==best_combo['exit_rule']) &
    (df_trades['stop_rule']==best_combo['stop_rule'])
].copy()
print(best_trades[['session_date','entry_time','exit_time','pnl_pct','exit_reason','duration_h']].to_string(index=False))
