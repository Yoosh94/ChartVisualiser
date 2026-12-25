// What passing minutes do to the open trade or waiting order. Every way of moving replay forward
// uses this, so one skip and many single steps give the same result.

import type { Candle, Trade } from '../types';
import { checkTradeHit, closeTrade, updateTradeExcursions } from './tradeCalculations';

/** Check one minute, in order: fill, then stop, then target. */
function passMinute(trade: Trade, candle: Candle): Trade {
  let open = trade;
  if (open.status === 'pending') {
    // The order fills when the candle trades through its price.
    if (candle.low > open.entryPrice || candle.high < open.entryPrice) return open;
    open = {
      ...open,
      status: 'active',
      entryTime: candle.time,
      legs: [{ tradeId: open.id!, type: 'entry', time: candle.time, price: open.entryPrice, size: open.initialSize }],
      updatedAt: new Date(),
    };
  }
  if (open.currentSize <= 0) return open;

  open = { ...open, ...updateTradeExcursions(open, candle) };
  const hit = checkTradeHit(open, candle);
  if (!hit) return open;
  return { ...open, ...closeTrade(open, hit === 'stop_loss' ? open.stopLoss : open.takeProfit!, candle.time, hit) };
}

/**
 * Check an open trade against candles[from] up to, but not including, candles[to]. `end` is where
 * replay may move to: just past the candle that closed the trade, or `to`.
 */
export function passMinutes(trade: Trade, candles: Candle[], from: number, to: number): { trade: Trade; end: number } {
  let current = trade;
  for (let i = from; i < to; i++) {
    current = passMinute(current, candles[i]);
    if (current.status === 'closed') return { trade: current, end: i + 1 };
  }
  return { trade: current, end: to };
}
