// What passing minutes do to the open trades and waiting orders. Every way of moving replay forward
// uses this, so one skip and many single steps give the same result.

import type { Candle, Trade } from '../types';
import { checkTradeHit, closeHits, fillOrder, updateTradeExcursions } from './tradeCalculations';

/** Whether something of the trade was closed between these two states of it. */
export const gaveUp = (before: Trade, after: Trade): boolean =>
  after.status === 'closed' || (before.status === 'active' && after.currentSize < before.currentSize);

/** Whether a waiting order filled between these two states of it. Replay stops there, to ask for its note. */
const filled = (before: Trade, after: Trade): boolean => before.status === 'pending' && after.status !== 'pending';

/**
 * Check one minute of one open trade or order, in order: fill, then stops, then target. What the candle's
 * open has already passed happens at the open. `last` is the close before it, the side price comes from.
 */
function passMinute(trade: Trade, candle: Candle, last: number | undefined): Trade {
  let open = trade;
  let heldAtOpen = true;
  if (open.status === 'pending') {
    const { entryPrice } = open;
    const jumped = last !== undefined && (last - entryPrice) * (candle.open - entryPrice) < 0;
    // Otherwise the order fills when the candle trades through its price.
    if (!jumped && (candle.low > entryPrice || candle.high < entryPrice)) return open;
    open = { ...fillOrder(open, candle.time, jumped ? candle.open : entryPrice), updatedAt: new Date() };
    // One that fills during the candle was not there at its open.
    heldAtOpen = jumped;
  }
  if (open.currentSize <= 0) return open;

  if (heldAtOpen) {
    const opening = { ...candle, high: candle.open, low: candle.open, close: candle.open };
    if (checkTradeHit(open, opening)) {
      open = closeHits({ ...open, ...updateTradeExcursions(open, opening) }, opening, true);
      if (open.currentSize <= 0) return open;
    }
  }

  open = { ...open, ...updateTradeExcursions(open, candle) };
  return closeHits(open, candle);
}

/**
 * Check the open trades and waiting orders against candles[from] up to, but not including, candles[to],
 * minute by minute, all of them together. `end` is where replay may move to: just past the first candle
 * that fills an order or closes any of them or any entry of one, or `to`. Every one has then been checked up to there. `trades` come back in
 * the order given, one that nothing happened to as the same object.
 */
export function passMinutes(trades: Trade[], candles: Candle[], from: number, to: number): { trades: Trade[]; end: number } {
  let current = trades;
  for (let i = from; i < to; i++) {
    const before = current;
    current = current.map(trade => passMinute(trade, candles[i], candles[i - 1]?.close));
    if (current.some((trade, k) => filled(before[k], trade) || gaveUp(before[k], trade))) return { trades: current, end: i + 1 };
  }
  return { trades: current, end: to };
}
