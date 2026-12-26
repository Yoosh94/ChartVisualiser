import { expect, it } from 'vitest';
import type { Trade, TradePlacement } from '../types';
import { levelsToShow, widenRange } from './levelRange';

const trade = (over: Partial<Trade>) =>
  ({ status: 'active', entryPrice: 100, stopLoss: 95, takeProfit: 120, ...over }) as Trade;
const none = { step: 'idle' } as TradePlacement;

it('takes the levels of every open trade, waiting order and draft, and of no closed trade', () => {
  expect(levelsToShow([trade({})], none)).toEqual([100, 95, 120]);
  expect(levelsToShow([trade({ status: 'pending', takeProfit: undefined })], none)).toEqual([100, 95]);
  expect(levelsToShow([trade({ status: 'closed' })], none)).toEqual([]);
  expect(levelsToShow([], { step: 'draft', entryPrice: 50, stopLoss: 40, takeProfit: 70 } as TradePlacement))
    .toEqual([50, 40, 70]);
  expect(levelsToShow([trade({}), trade({ entryPrice: 80, stopLoss: 70, takeProfit: 90 })], none)).toEqual([100, 95, 120, 80, 70, 90]);
});

it('widens the price range to hold them, and keeps the rest of what the chart worked out', () => {
  const info = { priceRange: { minValue: 98, maxValue: 102 }, margins: { above: 1, below: 2 } };
  expect(widenRange(info, [95, 120])).toEqual({ ...info, priceRange: { minValue: 95, maxValue: 120 } });
  expect(widenRange(info, [])).toBe(info);
  expect(widenRange(null, [95])).toBeNull();
});
