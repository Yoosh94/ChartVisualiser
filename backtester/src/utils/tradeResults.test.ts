// R and profit follow from a trade's actions.
import { describe, expect, it } from 'vitest';
import { convertTrade, openR, partsOf, withResults } from '../../server/tradeResults.mjs';
import type { Trade, TradeAction, TradeDirection } from '../types';
import { calculatePotentialMaxRR, createPartialExit, createReentry, moveLevels, fillOrder, placeTrade, updateTradeExcursions } from './tradeCalculations';

const trade = (actions: TradeAction[], direction: TradeDirection = 'long') =>
  withResults({ direction, actions } as unknown as Trade);
const enter = (time: number, price: number, size: number, stop: number, risk: number, type: 'filled' | 'added' = 'filled'): TradeAction =>
  ({ type, time, price, size, stop, risk });
const exit = (time: number, price: number, size: number, over: Partial<TradeAction> = {}): TradeAction =>
  ({ type: 'closed', time, price, size, ...over });

/** A market buy or sell through the same functions the store uses. */
const buy = (price: number, stop: number, size = 1, direction: TradeDirection = 'long') => placeTrade({
  uid: 't', entryTime: 60, entryPrice: price, stopLoss: stop, initialSize: size, currentSize: size, direction,
  weightedEntryPrice: price, legs: [], status: 'active',
} as unknown as Trade, 60, true);
const add = (t: Trade, price: number, size: number) => ({ ...t, ...createReentry(t, price, 120, size).tradeUpdates }) as Trade;
const sell = (t: Trade, price: number, size: number) => ({ ...t, ...createPartialExit(t, price, 180, size).tradeUpdates }) as Trade;
const passed = (t: Trade, high: number, low: number) =>
  ({ ...t, ...updateTradeExcursions(t, { time: 120, open: t.entryPrice, high, low, close: t.entryPrice }) }) as Trade;

describe('R adds up by entry', () => {
  const two = [enter(1, 100, 0.7, 90, 0.7), enter(2, 110, 0.6, 105, 0.3, 'added')];

  it('is +2R when both entries close at 120', () => {
    expect(trade([...two, exit(3, 120, 1.3)]).rMultiple).toBe(2);
  });

  it('is -1R when each closes at its own stop', () => {
    expect(trade([...two, exit(3, 105, 0.6, { type: 'partlyClosed', entry: 1 }), exit(4, 90, 0.7)]).rMultiple).toBe(-1);
  });

  it('takes from the oldest entry unless the exit names one', () => {
    const { exits, entries } = partsOf(trade([...two, exit(3, 120, 0.7, { type: 'partlyClosed' })]));
    expect([exits[0].pnl, entries[0].open, entries[1].open]).toEqual([14, 0, 0.6]);
  });

  it('is +1.5R closing half at 110 and half at 120', () => {
    expect(sell(sell(buy(100, 90), 110, 0.5), 120, 0.5).rMultiple).toBe(1.5);
  });

  it('keeps the stop at the fill, however it is moved later', () => {
    expect(sell(moveLevels(buy(100, 90), { stopLoss: 100 }, 90), 120, 1).rMultiple).toBe(2);
  });
});

describe('R follows what was risked, whatever the size', () => {
  it.each([1, 2])('is +2R at a target twice the stop distance, at size %d', (size) => {
    const closed = sell(passed(buy(100, 90, size), 120, 99), 120, size);
    expect([closed.rMultiple, closed.maxRR, closed.pnl]).toEqual([2, 2, 20 * size]);
  });

  it.each([1, 0.5])('is twice the risk of %dR, whatever its size', (risk) => {
    for (const size of [1, 2]) {   // 1R worth twice as much doubles the size
      const closed = trade([{ ...enter(1, 100, size, 90, risk), best: 120 }, exit(2, 120, size)]);
      expect([closed.rMultiple, closed.maxRR]).toEqual([2 * risk, 2 * risk]);
    }
  });

  it.each([1, 2])('weighs each entry in Max RR and Potential Max RR by its risk (size x%d)', (k) => {
    const open = trade([enter(60, 100, 0.7 * k, 90, 0.7), enter(120, 110, 0.6 * k, 105, 0.3, 'added')]);
    expect(passed(open, 120, 108).maxRR).toBe(2);   // 0.7 x 2 + 0.3 x 2
    const candles = [{ time: 180, open: 110, high: 120, low: 108, close: 115 }];
    expect(calculatePotentialMaxRR(open, candles)).toBeCloseTo(2, 8);
  });

  it('stops counting each entry\'s best price once it is closed or, for Potential Max RR, stopped out', () => {
    let t = add(buy(100, 90), 110, 1);                   // the addition risks as the trade's stop has it
    t = sell(t, 110, 1);                                 // the first entry is closed
    expect(passed(t, 130, 109).maxRR).toBe(2);           // only the addition's 20 points, on its 2R
    const candles = [
      { time: 120, open: 100, high: 110, low: 89, close: 95 },
      { time: 180, open: 95, high: 130, low: 95, close: 120 },
    ];
    expect(calculatePotentialMaxRR(buy(100, 90), candles)).toBe(0);
  });
});

describe('profit is what the exits brought in minus what the entries cost', () => {
  it.each(['long', 'short'] as const)('is 22.5 points after closing half, adding half back and closing (%s)', (direction) => {
    const at = (price: number) => (direction === 'long' ? price : 200 - price);
    let t = buy(at(100), at(90), 1, direction);
    t = sell(t, at(110), 0.5);
    t = add(t, at(105), 0.5);
    expect(openR(t, at(120))).toBe(1.75);
    t = sell(t, at(120), 1);
    expect([t.status, t.pnl, t.rMultiple]).toEqual(['closed', 22.5, 2.25]);
  });
});

describe('an addition', () => {
  it('takes the first stop when the moved one is no longer below its price', () => {
    const t = add(moveLevels(sell(buy(100, 90), 110, 0.5), { stopLoss: 108 }, 90), 105, 0.5);
    expect(t.legs.at(-1)).toMatchObject({ type: 'reentry', stop: 90, risk: 0.75 });
  });
});

describe('a trade saved before', () => {
  const leg = (type: Trade['legs'][number]['type'], price: number, size: number) => ({ type, time: 60, price, size });
  const old = (over: Partial<Trade>) => ({
    uid: 'old', direction: 'long', entryTime: 60, entryPrice: 100, stopLoss: 100, initialStopLoss: 90, takeProfit: 130,
    initialSize: 1, currentSize: 0, weightedEntryPrice: 100, status: 'closed', legs: [], ...over,
  }) as unknown as Trade;

  it('of size 2 that showed 4R shows 2R, with the same entries, exits and levels', () => {
    const before = old({
      initialSize: 2, legs: [leg('entry', 100, 2), leg('final_exit', 120, 2)], exitTime: 60, exitPrice: 120,
      pnl: 40, rMultiple: 4, maxRR: 4, maxFavorableExcursion: 20,
    });
    const after = convertTrade(before);
    expect([after.rMultiple, after.pnl, after.maxRR]).toEqual([2, 40, 2]);
    expect(after).toMatchObject({ entryPrice: 100, exitPrice: 120, stopLoss: 100, initialStopLoss: 90, takeProfit: 130 });
    expect(after.legs.map(l => [l.type, l.price, l.size])).toEqual([['entry', 100, 2], ['final_exit', 120, 2]]);
    expect(convertTrade(after)).toBe(after);
  });

  it('gives an addition the first stop, and counts its result as profit over the first risk', () => {
    const after = convertTrade(old({
      legs: [leg('entry', 100, 1), leg('partial_exit', 110, 0.5), leg('reentry', 105, 0.5), leg('final_exit', 120, 1)],
      exitTime: 60, exitPrice: 120, pnl: 23.33,
    }));
    expect([after.pnl, after.rMultiple]).toEqual([22.5, 2.25]);
    expect(after.actions!.filter(a => a.type === 'added')).toMatchObject([{ stop: 90, risk: 0.75 }]);
  });

  it('uses the stop it has when the first was not recorded', () => {
    const after = convertTrade(old({ stopLoss: 95, initialStopLoss: undefined, legs: [leg('entry', 100, 1), leg('final_exit', 110, 1)] }));
    expect(after.rMultiple).toBe(2);
  });

  it('that is waiting stays waiting', () => {
    const after = convertTrade(old({ status: 'pending', currentSize: 1 }));
    expect(after).toMatchObject({ status: 'pending', currentSize: 1, legs: [], actions: [{ type: 'placed', price: 100, stop: 90, target: 130 }] });
  });

  it('keeps the results it had when its exit was not recorded', () => {
    const after = convertTrade(old({ legs: [], pnl: 7 }));
    expect([after.status, after.pnl]).toEqual(['closed', 7]);
  });
});

describe('closed trades saved with the typed size of their last exit', () => {
  const leg = (type: string, price: number, size: number) => ({ type, time: 60, price, size });
  const legs = [leg('entry', 100, 1), leg('partial_exit', 110, 0.3333), leg('partial_exit', 110, 0.3333), leg('final_exit', 130, 0.3333)];

  it('stays closed, the last exit taking everything still open', () => {
    const t = convertTrade({
      direction: 'long', entryTime: 60, entryPrice: 100, stopLoss: 90, initialSize: 1, status: 'closed', legs, exitTime: 60, exitPrice: 130,
    } as unknown as Trade);
    expect([t.status, t.currentSize, t.exitPrice, t.exitTime]).toEqual(['closed', 0, 130, 60]);
    expect(t.actions!.at(-1)).toMatchObject({ type: 'closed', size: 0.3334 });
  });
});

describe('an order whose stop was moved past its entry', () => {
  it.each([['long', 90, 105, 105], ['short', 110, 95, 95]] as const)('measures R from the first stop (%s)', (direction, stop, moved, out) => {
    const order = placeTrade({
      uid: 't', entryTime: 60, entryPrice: 100, stopLoss: stop, initialStopLoss: stop, initialSize: 1, currentSize: 1, direction,
      weightedEntryPrice: 100, legs: [], status: 'pending',
    } as unknown as Trade, 60, false);
    const closed = sell(fillOrder(moveLevels(order, { stopLoss: moved }, 90), 120), out, 1);
    expect([closed.pnl, closed.rMultiple]).toEqual([5, 0.5]);
    expect(closed.stopLoss).toBe(moved);
  });
});
