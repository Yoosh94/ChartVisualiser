import pandas as pd
t = pd.read_csv(r'C:\personalDev\ChartVisualiser\backtester\public\final_strategy_trades.csv', parse_dates=['entry_time'])
print('Long stats:')
lt = t[t['direction']=='long']
print(f'  Trades: {len(lt)}, WR: {(lt.pnl_r>0).mean()*100:.1f}%, Avg: {lt.pnl_r.mean():+.3f}R, Total: {lt.pnl_r.sum():+.1f}R')
print(f'  Target hits: {(lt.exit_reason=="target").sum()}, Stops: {(lt.exit_reason=="stop").sum()}, Close: {(lt.exit_reason=="close").sum()}, Time: {(lt.exit_reason=="time").sum()}')
print()
print('Short stats:')
st = t[t['direction']=='short']
print(f'  Trades: {len(st)}, WR: {(st.pnl_r>0).mean()*100:.1f}%, Avg: {st.pnl_r.mean():+.3f}R, Total: {st.pnl_r.sum():+.1f}R')
print(f'  Target hits: {(st.exit_reason=="target").sum()}, Stops: {(st.exit_reason=="stop").sum()}, Close: {(st.exit_reason=="close").sum()}, Time: {(st.exit_reason=="time").sum()}')
print()
print(f'Combined: {len(t)} trades, WR={(t.pnl_r>0).mean()*100:.1f}%, Avg={t.pnl_r.mean():+.3f}R, Total={t.pnl_r.sum():+.1f}R')
