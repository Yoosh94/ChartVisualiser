import { describe, expect, it } from 'vitest';
import { contractOf } from './lots';
import { atLastPrice, checkDraft, draftFigures, levelProblem, newLevels, shiftLevels } from './tradeDraft';

const levels = { entryPrice: 100, stopLoss: 90, takeProfit: 120 };
const money = { contract: contractOf('GOLD_DUKA'), usdPerQuote: 1, riskAmount: 100 };
const draft = { step: 'draft' as const, direction: 'long' as const, risk: 1 };

describe('a new draft', () => {
  it('has the stop on the losing side and the target at the default R:R', () => {
    expect(newLevels(100, 10, 'long', 2, 'GOLD_DUKA')).toEqual(levels);
    expect(newLevels(100, 10, 'short', 2, 'GOLD_DUKA')).toEqual({ entryPrice: 100, stopLoss: 110, takeProfit: 80 });
  });

  it('is in prices as the instrument quotes them', () => {
    expect(newLevels(1.0834512, 0.0012345, 'long', 2, 'EURUSD_DUKA')).toEqual({ entryPrice: 1.08345, stopLoss: 1.08222, takeProfit: 1.08591 });
  });
});

it('takes the last close as the instrument quotes it, whatever decimals the price file has', () => {
  expect(atLastPrice(2000.38, 2000.375, 'GOLD_DUKA')).toBe(true);
  expect(atLastPrice(2000.37, 2000.375, 'GOLD_DUKA')).toBe(false);
  expect(atLastPrice(1.085, 1.085, 'EURUSD_DUKA')).toBe(true);
  expect(atLastPrice(1.08501, 1.085, 'EURUSD_DUKA')).toBe(false);
});

it('moves all three levels together', () => {
  expect(shiftLevels(levels, 5, 'GOLD_DUKA')).toEqual({ entryPrice: 105, stopLoss: 95, takeProfit: 125 });
});

it('shows risk, target and R:R as a level moves', () => {
  expect(draftFigures(draft, levels, money)).toMatchObject({ riskPoints: 10, targetPoints: 20, rr: 2, size: 0.1, risk: 1 });
  expect(draftFigures(draft, { ...levels, takeProfit: 130 }, money)).toMatchObject({ riskPoints: 10, targetPoints: 30, rr: 3 });
});

describe('levels that make no sense', () => {
  it.each([
    ['long', 105, 120, 'stop below'], ['long', 90, 95, 'target above'],
    ['short', 95, 80, 'stop above'], ['short', 110, 105, 'target below'],
  ] as const)('are named: %s with stop %d and target %d', (direction, stop, target, words) => {
    expect(levelProblem(direction, 100, stop, target)).toContain(words);
    expect(checkDraft({ ...draft, direction }, { entryPrice: 100, stopLoss: stop, takeProfit: target }, money))
      .toEqual({ problem: expect.stringContaining(words) });
  });
});
