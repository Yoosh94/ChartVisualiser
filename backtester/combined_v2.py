"""
Combined Short + Long — 1 trade per day, first trigger wins.
Both sides use EMA10 filter: first 5 post-09:00 15m candles.
Short also requires 09:00-09:30 bearish candle.
"""
import pandas as pd, numpy as np, time, sys, warnings
from pathlib import Path
from datetime import timedelta
warnings.filterwarnings('ignore')
sys.stdout.reconfigure(line_buffering=True)

DATA = Path(r'C:\personalDev\ChartVisualiser\backtester\public\data\JP225_DUKA')
OUT = Path(r'C:\personalDev\ChartVisualiser\backtester\public')
t0 = time.time()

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
data['jst_min'] = data['jst'].dt.hour * 60 + data['jst'].dt.minute
data['jst_hour'] = data['jst'].dt.hour
data['jst_date'] = data['jst'].dt.date
data['session_date'] = data['jst_date'].astype(object)
data.loc[data['jst_hour'] < 7, 'session_date'] = data['jst_date'] - timedelta(days=1)

# Adjusted minutes
data['15m_key'] = data['jst'].dt.floor('15min')
data['jst_min_fe'] = data['jst_min'].astype(float)
for sd, grp in data.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    if roll.any(): data.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440

# 15m candles with EMAs
c15 = data.groupby(['session_date','15m_key']).agg(
    jst=('jst','first'), open=('open','first'),
    high=('high','max'), low=('low','min'),
    close=('close','last'),
).reset_index()
c15['jst_min'] = c15['jst'].dt.hour * 60 + c15['jst'].dt.minute
for sd, grp in c15.groupby('session_date'):
    idxs = grp.index; vals = grp['jst_min'].values
    roll = np.diff(vals, prepend=vals[0]) < -500
    c15.loc[idxs, 'jst_min_fe'] = vals + np.cumsum(roll) * 1440
c15['ema10'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=10, adjust=False).mean())
c15['ema5'] = c15.groupby('session_date')['close'].transform(lambda x: x.ewm(span=5, adjust=False).mean())
print(f'  {len(c15):,} candles', flush=True)

T07, T09 = 420, 540

def get_ema_filter(sd, direction):
    """Check first 5 post-09:00 15m candles against EMA10."""
    sc15 = c15[c15['session_date'] == sd].sort_values('jst_min_fe')
    post9 = sc15[sc15['jst_min_fe'] >= T09].head(5)
    if len(post9) < 5: return False
    if direction == 'short':
        return (post9['close'] < post9['ema10']).all()
    else:
        return (post9['close'] > post9['ema10']).all()

def get_c30_bearish(sc):
    """Check 09:00-09:30 candle bearish."""
    c30 = sc[(sc['jst_min']>=540)&(sc['jst_min']<570)]
    return len(c30) >= 3 and c30.iloc[-1].close < c30.iloc[0].open

# Build sessions dict
sessions = {}
for sd, grp in data.groupby('session_date'):
    sc = grp.sort_values('jst_min_fe').reset_index(drop=True)
    sessions[sd] = sc

trades = []
for sd, sc in sessions.items():
    asia = sc[(sc['jst_min']>=T07)&(sc['jst_min']<T09)]
    if len(asia) < 3: continue
    asia_high = asia['high'].max()
    asia_low = asia['low'].min()

    # Find first breakout after 09:00
    post9 = sc[sc['jst_min'] >= T09]
    if len(post9) < 2: continue

    long_break = post9[post9['high'] > asia_high]
    short_break = post9[post9['low'] < asia_low]

    long_idx = long_break.index[0] if len(long_break) > 0 else None
    short_idx = short_break.index[0] if len(short_break) > 0 else None

    # Determine first trigger
    first_dir = None
    first_idx = None
    first_ep = None

    # Check order of breakouts
    if long_idx is not None and short_idx is not None:
        if long_idx < short_idx:
            first_dir = 'long'; first_idx = long_idx
        else:
            first_dir = 'short'; first_idx = short_idx
    elif long_idx is not None:
        first_dir = 'long'; first_idx = long_idx
    elif short_idx is not None:
        first_dir = 'short'; first_idx = short_idx
    else:
        continue  # no breakout

    # Check EMA filter
    ema_pass = get_ema_filter(sd, first_dir)

    # For short, ALSO need c30_bearish (additional filter)
    if first_dir == 'short':
        c30_bear = get_c30_bearish(sc)
        if not (ema_pass and c30_bear):
            # Short filter failed. Can we take long instead if it also triggered?
            if long_idx is not None and long_idx > first_idx:
                # Long ALSO triggered (later). Check long EMA filter.
                if get_ema_filter(sd, 'long'):
                    first_dir = 'long'; first_idx = long_idx
                else:
                    continue  # both filters fail
            else:
                continue  # short filter fails, no long trigger
    else:  # first_dir == 'long'
        if not ema_pass:
            # Long EMA failed. Can we take short?
            if short_idx is not None and short_idx > first_idx:
                if get_ema_filter(sd, 'short') and get_c30_bearish(sc):
                    first_dir = 'short'; first_idx = short_idx
                else:
                    continue
            else:
                continue

    # Enter at first_idx open
    ep = sc.loc[first_idx, 'open']
    direction = first_dir

    # Compute trade
    post = sc.iloc[first_idx+1:].reset_index(drop=True)
    if len(post) < 2: continue
    highs = post['high'].values; lows = post['low'].values
    closes = post['close'].values; jst_fe = post['jst_min_fe'].values
    n = len(highs); exit_idx = n - 1; exit_reason = 'close'

    if direction == 'short':
        sp = ep * 1.03
        si = np.where(highs >= sp)[0]
        si = si[0] if len(si) > 0 else n
        if si < exit_idx:
            exit_idx = si; exit_reason = 'stop'
        # Time exit at 06:00 next day
        time_hit = np.where(jst_fe >= 1800)[0]
        if len(time_hit) > 0 and time_hit[0] < exit_idx:
            exit_idx = time_hit[0]; exit_reason = 'time'

        xp = sp if exit_reason == 'stop' else closes[min(exit_idx, n-1)]
        pnl = (ep - xp) / ep * 100
    else:  # long
        sp = ep * 0.97
        si = np.where(lows <= sp)[0]
        si = si[0] if len(si) > 0 else n
        if si < exit_idx:
            exit_idx = si; exit_reason = 'stop'

        # RR target at 2× stop distance (L3)
        tp = ep * (1 + 0.03 * 2.0)
        hit = np.where(highs[:exit_idx+1] >= tp)[0]
        if len(hit) > 0 and hit[0] < exit_idx:
            exit_idx = hit[0]; exit_reason = 'rr_target'

        xp = sp if exit_reason == 'stop' else closes[min(exit_idx, n-1)]
        pnl = (xp - ep) / ep * 100

    trades.append({
        'sd': sd, 'direction': direction, 'entry_time': sc.loc[first_idx, 'jst'],
        'entry_price': round(ep, 2), 'exit_price': round(xp, 2),
        'pnl': round(pnl, 3), 'reason': exit_reason,
    })

# ─── RESULTS ──────────────────────────────────────────────────────────
df = pd.DataFrame(trades)
arr = df['pnl'].values

print(f'\n{"="*60}')
print(f'COMBINED STRATEGY (1 trade/day, EMA filter both sides)')
print(f'{"="*60}')
print(f'Total trades: {len(df)}')
print(f'WR: {(arr>0).mean()*100:.1f}%')
print(f'Avg PnL: {arr.mean():+.3f}R')
print(f'Total PnL: {arr.sum():+.1f}R')

cum = np.cumsum(arr)
dd = cum - np.maximum.accumulate(cum)
print(f'Max DD: {dd.min():+.1f}R')
print(f'Final DD: {dd[-1]:+.1f}R')

long_trades = df[df['direction'] == 'long']
short_trades = df[df['direction'] == 'short']
print(f'\nLong trades: {len(long_trades)} — WR={(long_trades["pnl"]>0).mean()*100:.1f}% tot={long_trades["pnl"].sum():+.1f}R')
print(f'Short trades: {len(short_trades)} — WR={(short_trades["pnl"]>0).mean()*100:.1f}% tot={short_trades["pnl"].sum():+.1f}R')

for reason, grp in df.groupby('reason'):
    garr = grp['pnl'].values
    print(f'  {reason:<15s} T={len(grp):>3d} WR={(garr>0).mean()*100:>5.1f}% avg={garr.mean():>+6.3f}R')

print(f'\nYear-by-year:')
df['year'] = pd.Series(pd.to_datetime([str(s) for s in df['sd']])).dt.year.values
all_pos = True
for yr, grp in df.groupby('year'):
    tot = grp['pnl'].sum()
    if tot <= 0: all_pos = False
    print(f'  {yr}: T={len(grp):>3d}  WR={(grp["pnl"]>0).mean()*100:>5.1f}%  '
          f'avg={grp["pnl"].mean():>+6.3f}R  tot={tot:>+7.1f}R')
print(f'Every year positive: {all_pos}')

# Trade count by direction per year
print(f'\nDirection mix per year:')
for yr, grp in df.groupby('year'):
    long_ct = (grp['direction'] == 'long').sum()
    short_ct = (grp['direction'] == 'short').sum()
    print(f'  {yr}: long={long_ct} short={short_ct}')

print(f'\nDays without trades: {1692 - len(df)} out of {1692} ({((1692-len(df))/1692)*100:.1f}%)')
print(f'Done. {time.time()-t0:.1f}s')
