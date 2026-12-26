// What passing minutes do to the open trades and waiting orders. Every way of moving replay forward
// uses this, so one skip and many single steps give the same result.

import type { Candle, Trade } from '../types';
import { closeHits, fillOrder, updateTradeExcursions } from './tradeCalculations';

/** Whether something of the trade was closed between these two states of it. */
export const gaveUp = (before: Trade, after: Trade): boolean =>
  after.status === 'closed' || (before.status === 'active' && after.currentSize < before.currentSize);

/** Check one minute of one open trade or order, in order: fill, then stops, then target. */
function passMinute(trade: Trade, candle: Candle): Trade {
  let open = trade;
  if (open.status === 'pending') {
    // The order fills when the candle trades through its price.
    if (candle.low > open.entryPrice || candle.high < open.entryPrice) return open;
    open = { ...fillOrder(open, candle.time), updatedAt: new Date() };
  }
  if (open.currentSize <= 0) return open;

  open = { ...open, ...updateTradeExcursions(open, candle) };
  return closeHits(open, candle);
}

/**
 * Check the open trades and waiting orders against candles[from] up to, but not including, candles[to],
 * minute by minute, all of them together. `end` is where replay may move to: just past the first candle
 * that closes any of them or any entry of one, or `to`. Every one has then been checked up to there. `trades` come back in
 * the order given, one that nothing happened to as the same object.
 */
export function passMinutes(trades: Trade[], candles: Candle[], from: number, to: number): { trades: Trade[]; end: number } {
  let current = trades;
  for (let i = from; i < to; i++) {
    const before = current;
    current = current.map(trade => passMinute(trade, candles[i]));
    if (current.some((trade, k) => gaveUp(before[k], trade))) return { trades: current, end: i + 1 };
  }
  return { trades: current, end: to };
}
