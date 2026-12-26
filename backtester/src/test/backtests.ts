import type { Backtest } from '../types';

/** A saved backtest on gold. */
export const makeBacktest = (over: Partial<Backtest> = {}): Backtest => ({
  uid: 'bt1', name: 'Gold test', symbol: 'GOLD_DUKA', playbookUid: 'pb1', startDate: '2024-11-01', commission: 7,
  replayTime: Date.parse('2024-11-01T00:00:00Z') / 1000, createdAt: new Date('2026-12-01T00:00:00Z'), ...over,
});
