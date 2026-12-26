import { describe, expect, it } from 'vitest';
import type { Trade, TradeDirection } from '../types';
import { tradeAsOf } from './tradeAsOf';
import { cancelOrder, fillOrder, moveLevels, placeTrade } from './tradeCalculations';
import { changedLevels, levelMoveProblem, type TradeLevels } from './tradeLevels';

const trade = (direction: TradeDirection, filled: boolean): Trade => {
  const short = direction === 'short';
  return placeTrade({
    uid: 't', entryTime: 0, entryPrice: 100, stopLoss: short ? 110 : 90, initialStopLoss: short ? 110 : 90,
    takeProfit: short ? 80 : 120, initialSize: 1, currentSize: 1, direction, legs: [],
    status: filled ? 'active' : 'pending',
  } as unknown as Trade, 0, filled);
};
const problem = (t: Trade, changes: TradeLevels, last = 95) => levelMoveProblem(t, changes, last, 'GOLD_DUKA');

describe('moving a level', () => {
  it('counts only the levels that differ', () => {
    expect(changedLevels(trade('long', true), { stopLoss: 90, takeProfit: 130 })).toEqual({ takeProfit: 130 });
  });

  it('refuses a short\'s stop or target only once it is past the last price', () => {
    const short = trade('short', true);
    expect(problem(short, { stopLoss: 94.99 })).toContain('The stop was not moved.');
    expect(problem(short, { takeProfit: 95.01 })).toContain('The target was not moved.');
    expect(problem(short, { stopLoss: 95 })).toBeNull();
    expect(problem(short, { takeProfit: 95 })).toBeNull();
    // As the instrument quotes it, a price file's third decimal is the same price.
    expect(problem(short, { stopLoss: 95 }, 95.004)).toBeNull();
  });

  it('keeps a waiting short\'s levels in order, whatever the price', () => {
    const order = trade('short', false);
    expect(problem(order, { entryPrice: 110 })).toContain('stop stays above its entry');
    expect(problem(order, { entryPrice: 80 })).toContain('target stays below its entry');
    expect(problem(order, { stopLoss: 100 })).toContain('stop stays above its entry');
    expect(problem(order, { takeProfit: 101 })).toContain('target stays below its entry');
    expect(problem(order, { entryPrice: 85 })).toBeNull();
  });

  it('shows a cancelled order\'s entry as it was at the replay time', () => {
    const moved = moveLevels(trade('long', false), { entryPrice: 98 }, 600, { size: 0.5, risk: 1 });
    const cancelled = cancelOrder(moved, 1200);
    expect(tradeAsOf(cancelled, 300)).toMatchObject({ entryPrice: 100, initialSize: 1 });
    expect(tradeAsOf(cancelled, 900)).toMatchObject({ entryPrice: 98, initialSize: 0.5 });
  });

  it('fills with the R the moved entry was sized to', () => {
    const moved = moveLevels(trade('long', false), { entryPrice: 98 }, 600, { size: 0.5, risk: 0.9 });
    expect(fillOrder(moved, 700).actions!.at(-1)).toMatchObject({ price: 98, size: 0.5, risk: 0.9 });
  });
});
