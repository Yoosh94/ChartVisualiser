import { expect, it } from 'vitest';
import type { Time } from 'lightweight-charts';
import type { Trade, TradeAction } from '../types';
import { tradeFills } from './tradeMarkers';
import { placeTrade, createPartialExit, createReentry } from './tradeCalculations';

/** A long for 1 at minute 1, partly closed at minute 10, added to at minute 20 and closed at minute 30. */
function managed(direction: 'long' | 'short' = 'long'): Trade {
  let trade = placeTrade({
    uid: 't', direction, status: 'active', entryTime: 60, entryPrice: 100, stopLoss: direction === 'long' ? 90 : 140, takeProfit: direction === 'long' ? 130 : 70,
    initialSize: 1, currentSize: 1, legs: [], actions: [] as TradeAction[],
  } as unknown as Trade, 60, true);
  trade = { ...trade, ...createPartialExit(trade, 110, 600, 0.5).tradeUpdates };
  trade = { ...trade, ...createReentry(trade, 105, 1200, 0.5).tradeUpdates };
  return { ...trade, ...createPartialExit(trade, 120, 1800, trade.currentSize).tradeUpdates };
}
const fills = (replayTime: number, direction?: 'long' | 'short') =>
  tradeFills([managed(direction)], replayTime, t => t as Time, 2);
const marked = (replayTime: number) => fills(replayTime).map(f => f.text);

it('marks each entry, addition, partial close and exit once replay has reached it', () => {
  expect(marked(1860)).toEqual(['L x1.00 @ 100.00', 'PE x0.50 @ 110.00', 'RE x0.50 @ 105.00', 'W x1.00 @ 120.00']);
  // Gone back to before the exit: it and nothing later is marked.
  expect(marked(1800)).toEqual(['L x1.00 @ 100.00', 'PE x0.50 @ 110.00', 'RE x0.50 @ 105.00']);
  expect(marked(1200)).toEqual(['L x1.00 @ 100.00', 'PE x0.50 @ 110.00']);
  expect(marked(660)).toEqual(['L x1.00 @ 100.00', 'PE x0.50 @ 110.00']);
  expect(marked(600)).toEqual(['L x1.00 @ 100.00']);
  expect(marked(60)).toEqual([]);
});

it('puts each fill at its own price on its own time', () => {
  expect(fills(1860).map(f => [f.time, f.price])).toEqual([[60, 100], [600, 110], [1200, 105], [1800, 120]]);
});

it('calls a fill a buy or a sell by whether it opens or closes the trade, and by the direction', () => {
  expect(fills(1860).map(f => f.side)).toEqual(['buy', 'sell', 'buy', 'sell']);
  expect(fills(1860, 'short').map(f => f.side)).toEqual(['sell', 'buy', 'sell', 'buy']);
});
