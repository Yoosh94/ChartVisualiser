import { describe, expect, it } from 'vitest';
import type { Candle, Trade } from '../types';
import { calculatePotentialMaxRR, closeHits, createPartialExit, createReentry, moveEntryStop, moveLevels, placeTrade } from './tradeCalculations';
import { openEntries, partialProblem, stopLevels } from './tradeEntries';
import { tradeAsOf } from './tradeAsOf';

const base = (over: Partial<Trade> = {}) => placeTrade({
  uid: 'u', datasetName: 'X', symbol: 'X', direction: 'long', entryTime: 0, entryPrice: 100, stopLoss: 90, initialStopLoss: 90,
  takeProfit: 130, initialSize: 1, currentSize: 1, status: 'active', legs: [], comment: '', createdAt: new Date(0), updatedAt: new Date(0),
  ...over,
} as Trade, 0, true);
const candle = (high: number, low: number, time = 600) => ({ time, open: low, high, low, close: low }) as Candle;
const addAt = (trade: Trade, stop: number): Trade =>
  ({ ...trade, ...createReentry(trade, 110, 120, 1, undefined, { stop, risk: 0.5 }).tradeUpdates });
const stops = (trade: Trade) => openEntries(trade).map(e => e.stop);

describe('a stop of its own', () => {
  it('closes its entry and leaves the others, then the target takes the rest in the same minute', () => {
    const trade = addAt(base(), 105);
    const stopped = closeHits(trade, candle(108, 104));
    expect([stopped.status, stopped.currentSize, stopped.stopLoss]).toEqual(['active', 1, 90]);
    expect(stopped.rMultiple).toBe(-0.5);
    const both = closeHits(trade, candle(131, 104));
    expect([both.status, both.closeReason, both.exitPrice, both.currentSize]).toEqual(['closed', 'take_profit', 130, 0]);
  });

  it('leaves what a trade saved before kept: its moved stop stays every earlier entry\'s', () => {
    // A converted trade's list holds only the first stop.
    const moved = { ...base(), stopLoss: 99 };
    const added = addAt(moved, 95);
    expect(stops(added)).toEqual([99, 95]);
    expect(added.stopLoss).toBe(99);
    expect(stops(moveEntryStop(added, 1, 97, 200))).toEqual([99, 97]);
    // Before the addition, replay shows the trade as it was.
    expect(tradeAsOf({ ...added, status: 'closed', exitTime: 900 }, 100)!.legs).toHaveLength(1);
  });

  it('is moved with every other one by a move that names no entry', () => {
    expect(stops(moveLevels(addAt(base(), 105), { stopLoss: 101 }, 200))).toEqual([101, 101]);
  });

  it('stays when another entry is partly closed', () => {
    const trade = addAt(base(), 105);
    const part = { ...trade, ...createPartialExit(trade, 112, 200, 1, undefined, [0]).tradeUpdates } as Trade;
    expect([part.currentSize, part.stopLoss, stops(part)]).toEqual([1, 105, [105]]);
  });

  it('refuses a part larger than the entries chosen hold', () => {
    expect(partialProblem(addAt(base(), 105), 1.5, [1])).toBe('Nothing was closed. 1.00 lots is open in the entries chosen.');
    expect(partialProblem(addAt(base(), 105), 0.005)).toBe('Nothing was closed. 0.01 lots is the smallest size.');
  });

  it.each([
    ['long', 90, 105, 89, 111],
    ['short', 110, 95, 111, 89],
  ] as const)('exits in the order price reaches the stops when one minute hits both (%s)', (direction, first, second, extreme, at) => {
    const open = base({ direction, stopLoss: first, initialStopLoss: first, takeProfit: direction === 'long' ? 130 : 70 });
    const trade = { ...open, ...createReentry(open, direction === 'long' ? 110 : 90, 120, 1, undefined, { stop: second, risk: 0.5 }).tradeUpdates };
    const closed = closeHits(trade, direction === 'long' ? candle(at, extreme) : candle(extreme, at));
    expect(closed.legs.slice(-2).map(l => l.price)).toEqual([second, first]);
    expect(closed.exitPrice).toBe(first);
  });
});

it("looks for Potential Max RR only after the minute an entry was made at the close of", () => {
  // The addition is made at 110, the close of the minute that starts at 120 and went down to 104.
  const trade = addAt(base(), 105);
  const candles = [
    { time: 120, open: 106, high: 111, low: 104, close: 110 },
    { time: 180, open: 110, high: 130, low: 109, close: 130 },
  ];
  expect(calculatePotentialMaxRR(trade, candles)).toBeGreaterThanOrEqual(5);
  // So is an order filled at the last price as it is placed.
  expect(calculatePotentialMaxRR(base(), [{ time: 0, open: 95, high: 100, low: 89, close: 100 }, candles[1]])).toBe(3);
});

it('does not draw the dragged stop of an entry that has closed on another one', () => {
  const trade = addAt(base(), 105);
  const preview = { uid: 'u', entry: 1, stopLoss: 108 };
  const left = closeHits(trade, candle(108, 104));
  expect(stopLevels(left, preview)).toEqual([{ price: 90 }]);
  const three = { ...trade, ...createReentry(trade, 112, 180, 1, undefined, { stop: 100, risk: 0.5 }).tradeUpdates };
  const two = closeHits(three, candle(108, 104));
  expect(stopLevels(two, preview).map(l => l.price)).toEqual([90, 100]);
});
