"""
Bullish with DYNAMIC exits — no fixed time constraints.
Test trailing, profit targets, multi-session holds, reversal exits.
Entry: at 09:00 open (using pre-09:00 filters) or break of Asia high.
"""
import pandas as pd, numpy as np, time, sys, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')
sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
t0 = time.time()

print('Loading data...', flush=True)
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
data['session_date'] = data['jst_date'].astype(object)
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)
data['15m_key'] = data['jst'].dt.floor('15min')

# 15m candles
c15 = data.groupby(['session_date','15m_key']).agg(
    jst=('jst','first'), open=('open','first'),
    high=('high','max'), low=('low','min'),
    close=('close','last'), volume=('volume','sum'),
).reset_index()
c15['jst_min'] = c15['jst'].dt.hour * 60 + c15['jst'].dt.minute
for sd, grp in c15.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    c15.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440
for span in [5, 10, 20]:
    c15[f'ema{span}'] = c15.groupby('session_date')['close'].transform(
        lambda x: x.ewm(span=span, adjust=False).mean())

print(f'  {len(c15):,} 15m candles', flush=True)

# Sessions
sessions = {}
for sd, grp in data.groupby('session_date'):
    grp = grp.sort_values('jst').reset_index(drop=True)
    grp['jst_min_fe'] = grp['jst_min'].values.astype(float)
    rollover = np.diff(grp['jst_min'].values, prepend=grp['jst_min'].values[0]) < -500
    if rollover.any():
        grp['jst_min_fe'] += np.cumsum(rollover) * 1440
    sessions[sd] = grp
dates_sorted = sorted(sessions.keys())
print(f'  {len(sessions)} sessions', flush=True)

T07, T09 = 420, 540

# ─── ENTRY FUNCTIONS ──────────────────────────────────────────────────
def entry_at_09_open(sc):
    t = sc[sc['jst_min'] >= 540]
    if len(t) == 0: return None, None
    return t.index[0], t.iloc[0].close

def break_asia_high(sc):
    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(asia) < 3: return None, None
    ah = asia['high'].max()
    t = sc[(sc['jst_min']>=T09)&(sc['high']>ah)]
    if len(t) == 0: return None, None
    return t.index[0], t.iloc[0].close

def entry_at_0930_c30bull(sc):
    c30 = sc[(sc['jst_min']>=540)&(sc['jst_min']<570)]
    if len(c30) < 3: return None, None
    if c30.iloc[-1].close > c30.iloc[0].open:
        t = sc[sc['jst_min'] >= 570]
        if len(t) > 0: return t.index[0], t.iloc[0].open
    return None, None

# ─── FILTERS (pre-09:00 only, no look-ahead) ─────────────────────────
def get_filters(sc, sd):
    f = {}; f['no_filter'] = True
    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(asia) >= 3:
        f['asia_bull'] = asia.iloc[-1].close > asia.iloc[0].open
        a_rng = (asia['high'].max()-asia['low'].min())/asia.iloc[0].open*100
        f['asia_wide'] = a_rng >= 0.5
    prev = sessions.get(sd - timedelta(days=1))
    if prev is not None:
        gap = (sc.iloc[0].open - prev.iloc[-1].close) / prev.iloc[-1].close * 100
        f['gap_up'] = gap > 0
        f['gap_up_03'] = gap > 0.3
        f['gap_down'] = gap < 0
    return f

# ─── EXITS (all types) ────────────────────────────────────────────────
EXITS = []
# Time-based exits (various session times)
for h in [15, 18, 21, 0, 3, 6]:
    EXITS.append(('time', h, f'time_{h:02d}h'))
# Trailing stops from highest high
for pct in [0.3, 0.5, 0.8, 1.0, 1.5, 2.0, 3.0]:
    EXITS.append(('trail', pct, f'trail_{pct:.1f}pct'.replace('.','_')))
# Profit targets
for pct in [0.5, 1.0, 1.5, 2.0, 3.0]:
    EXITS.append(('profit', pct, f'profit_{pct:.1f}pct'.replace('.','_')))
# Time + trail combo
EXITS.append(('time_trail', (6, 1.0), 'time_06_trail_1pct'))
# Multi-session holds: trail but no time cap
EXITS.append(('trail_nc', 1.0, 'trail_1pct_nocap'))
EXITS.append(('trail_nc', 2.0, 'trail_2pct_nocap'))
# EMA cross exit
EXITS.append(('ema_cross', 10, 'ema10_cross'))
# Exit when 15m candle closes below entry price
EXITS.append(('breakeven', 0.0, 'breakeven'))
# Exit after N hours with trail
for h in [12, 24, 36]:
    EXITS.append(('time_trail', (h, 1.0), f'time_{h}h_trail_1pct'))

STOPS = {'sl_2pct':0.98, 'sl_3pct':0.97, 'sl_05pct':0.995, 'sl_1pct':0.99}
ENTRY_FUNCS = [('entry_at_09', entry_at_09_open),
               ('break_asia_high', break_asia_high),
               ('entry_at_0930', entry_at_0930_c30bull)]

print(f'\nTesting {len(ENTRY_FUNCS)} entries × {len(STOPS)} stops × {len(EXITS)} exits', flush=True)

def compute_trade(sc_full, entry_idx, ep, exit_spec, stop_val):
    """Process a trade with a given exit spec. Handles multi-session extends."""
    ex_type, ex_val = exit_spec
    post = sc_full.iloc[entry_idx+1:].reset_index(drop=True)
    if len(post) < 2:
        return None

    highs = post['high'].values
    lows = post['low'].values
    closes = post['close'].values
    jst_arr = post['jst_min_fe'].values
    n = len(highs)
    cum_high = np.maximum.accumulate(highs)
    pre_low = sc_full.loc[:entry_idx, 'low'].min()

    exit_idx = n - 1
    exit_price = closes[-1]
    exit_reason = 'close'

    # Stop
    if stop_val is not None:
        sp = ep * stop_val
        hit = np.where(lows <= sp)[0]
        if len(hit) > 0 and hit[0] < exit_idx:
            exit_idx = hit[0]; exit_price = sp; exit_reason = 'stop_' + str(stop_val)

    if ex_type == 'time':
        target = float(ex_val * 60)  # hours -> minutes
        hit = np.where(jst_arr >= target)[0]
        if len(hit) > 0 and hit[0] < exit_idx:
            exit_idx = hit[0]; exit_price = closes[hit[0]]; exit_reason = 'time'

    elif ex_type == 'trail':
        pb = (cum_high[:exit_idx+1] - lows[:exit_idx+1]) / cum_high[:exit_idx+1] * 100
        hit = np.where(pb >= ex_val)[0]
        if len(hit) > 0 and hit[0] < exit_idx:
            exit_idx = hit[0]; exit_price = closes[hit[0]]; exit_reason = f'trail_{ex_val}'

    elif ex_type == 'profit':
        tp = ep * (1 + ex_val / 100)
        hit = np.where(highs[:exit_idx+1] >= tp)[0]
        if len(hit) > 0 and hit[0] < exit_idx:
            exit_idx = hit[0]; exit_price = tp; exit_reason = f'profit_{ex_val}'

    elif ex_type == 'trail_nc':
        # No cap — trail from high, hold as long as needed (up to 7 days of data)
        pb = (cum_high - lows) / cum_high * 100
        hit = np.where(pb >= ex_val)[0]
        if len(hit) > 0:
            exit_idx = hit[0]; exit_price = closes[hit[0]]; exit_reason = f'trail_{ex_val}'
        else:
            # No trail triggered, exit at last bar
            exit_idx = n - 1; exit_price = closes[-1]; exit_reason = 'close'

    elif ex_type == 'time_trail':
        t_min, trail_pct = ex_val
        # Time cap first
        target = float(t_min * 60) if t_min > 12 else float(t_min * 60)
        time_hit = np.where(jst_arr >= target)[0]
        ti = time_hit[0] if len(time_hit) > 0 else exit_idx

        # Trail within the time window
        pb = (cum_high[:ti+1] - lows[:ti+1]) / cum_high[:ti+1] * 100
        trail_hit = np.where(pb >= trail_pct)[0]
        if len(trail_hit) > 0 and trail_hit[0] < exit_idx:
            exit_idx = trail_hit[0]; exit_price = closes[trail_hit[0]]; exit_reason = f'trail_{trail_pct}'
        if ti < exit_idx:
            exit_idx = ti; exit_price = closes[ti]; exit_reason = f'time_{t_min}h'

    elif ex_type == 'ema_cross':
        sc15 = c15[c15['session_date']==sc_full.iloc[entry_idx]['session_date']].sort_values('jst_min_fe')
        post15 = sc15[sc15['jst_min_fe']>=sc_full.iloc[entry_idx]['jst_min_fe']+15].reset_index(drop=True)
        for i in range(1, len(post15)):
            if post15.iloc[i].close < post15.iloc[i-1].close or post15.iloc[i].close < post15.iloc[i].ema10:
                exit_idx = min(exit_idx, i * 15)
                exit_price = closes[min(exit_idx, n-1)]
                exit_reason = 'ema_cross'
                break

    elif ex_type == 'breakeven':
        # Exit when price touches entry (breakeven) to protect capital
        pb = (cum_high[:exit_idx+1] - lows[:exit_idx+1]) / cum_high[:exit_idx+1] * 100
        hit = np.where(highs[:exit_idx+1] >= ep)[0]  # back to entry
        # But also trail from high to lock profit
        trail_pct = 0.5
        trail = np.where(pb >= trail_pct)[0]
        if len(trail) > 0 and trail[0] < exit_idx:
            exit_idx = trail[0]; exit_price = closes[trail[0]]; exit_reason = 'breakeven_trail'

    if exit_idx >= len(closes):
        exit_idx = len(closes) - 1
        exit_price = closes[-1] if len(closes) > 0 else ep

    pnl = (exit_price - ep) / ep * 100
    return pnl

# ─── MAIN LOOP ────────────────────────────────────────────────────────
results = {}
sess_count = 0

for sd, sc in sessions.items():
    filters = get_filters(sc, sd)

    for ename, efunc in ENTRY_FUNCS:
        entry = efunc(sc)
        if entry[0] is None: continue
        eidx, ep = entry
        if len(sc.iloc[eidx+1:]) < 2: continue

        for st_name, st_val in STOPS.items():
            for ex_type, ex_val, ex_name in EXITS:
                if ename == 'entry_at_0930' and ex_type == 'breakeven':
                    continue  # skip breakeven for 09:30 entry

                result = compute_trade(sc, eidx, ep, (ex_type, ex_val), st_val)
                if result is None: continue

                for fname, factive in filters.items():
                    if not factive: continue
                    key = (ename, ex_name, st_name, fname)
                    if key not in results: results[key] = []
                    results[key].append(result)

    sess_count += 1
    if sess_count % 300 == 0:
        print(f'  {sess_count} sessions, {len(results)} combos', flush=True)

print(f'Done. {len(results)} combos', flush=True)

# ─── RESULTS ──────────────────────────────────────────────────────────
print('\n' + '='*80)
print('TOP 40 BY TOTAL PNL (min 30 trades)')
print('='*80)
rows = []
for key, pnls in results.items():
    arr = np.array(pnls)
    if len(arr) < 30: continue
    rows.append({'entry':key[0],'exit':key[1],'stop':key[2],'filter':key[3],
                 'trades':len(arr),'wins':int((arr>0).sum()),
                 'wr':(arr>0).mean()*100,'avg':arr.mean(),'total':arr.sum()})
df = pd.DataFrame(rows).sort_values('total', ascending=False)
for _, r in df.head(40).iterrows():
    print(f'  {r["entry"]:<20s} / {r["exit"]:<25s} / {r["stop"]:<10s} / {r["filter"]:<20s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  '
          f'tot={r["total"]:>+7.1f}R')

print('\n' + '='*80)
print('WR > 55%, POSITIVE TOTAL (min 50 trades)')
print('='*80)
wr55 = df[(df['wr']>55)&(df['trades']>=50)&(df['total']>0)].sort_values('total', ascending=False)
for _, r in wr55.iterrows():
    print(f'  {r["entry"]:<20s} / {r["exit"]:<25s} / {r["stop"]:<10s} / {r["filter"]:<20s}  '
          f'T={r["trades"]:>4d}  WR={r["wr"]:>5.1f}%  avg={r["avg"]:>+6.3f}%  '
          f'tot={r["total"]:>+7.1f}R')

print(f'\nTotal combos: {len(results)}')
print(f'Done. {time.time()-t0:.1f}s')
