import { expect, it } from 'vitest';
import type { Time } from 'lightweight-charts';
import type { Trade, TradeAction } from '../types';
import { tradeMarkers } from './tradeMarkers';
import { placeTrade, createPartialExit, createReentry } from './tradeCalculations';

const colors = { entry: 'blue', up: 'green', down: 'red' };
/** A long for 1 at minute 1, partly closed at minute 10, added to at minute 20 and closed at minute 30. */
function managed(): Trade {
  let trade = placeTrade({
    uid: 't', direction: 'long', status: 'active', entryTime: 60, entryPrice: 100, stopLoss: 90, takeProfit: 130,
    initialSize: 1, currentSize: 1, legs: [], actions: [] as TradeAction[],
  } as unknown as Trade, 60, true);
  trade = { ...trade, ...createPartialExit(trade, 110, 600, 0.5).tradeUpdates };
  trade = { ...trade, ...createReentry(trade, 105, 1200, 0.5).tradeUpdates };
  return { ...trade, ...createPartialExit(trade, 120, 1800, trade.currentSize).tradeUpdates };
}
const marked = (replayTime: number) =>
  tradeMarkers([managed()], replayTime, t => t as Time, 2, colors).map(m => m.text);

it('marks each entry, addition, partial close and exit once replay has reached it', () => {
  expect(marked(1860)).toEqual(['L x1.00 @ 100.00', 'PE x0.50 @ 110.00', 'RE x0.50 @ 105.00', 'W x1.00 @ 120.00']);
  // Gone back to before the exit: it and nothing later is marked.
  expect(marked(1800)).toEqual(['L x1.00 @ 100.00', 'PE x0.50 @ 110.00', 'RE x0.50 @ 105.00']);
  expect(marked(1200)).toEqual(['L x1.00 @ 100.00', 'PE x0.50 @ 110.00']);
  expect(marked(660)).toEqual(['L x1.00 @ 100.00', 'PE x0.50 @ 110.00']);
  expect(marked(600)).toEqual(['L x1.00 @ 100.00']);
  expect(marked(60)).toEqual([]);
});

it('leaves out markers from before the first candle of the pane, which the library would move onto it', () => {
  const from = (first: number) => tradeMarkers([managed()], 1860, t => t as Time, 2, colors, first).map(m => m.time);
  expect(from(60)).toEqual([60, 600, 1200, 1800]);
  expect(from(1200)).toEqual([1200, 1800]);
});
