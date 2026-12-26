// Moving the levels of a trade already placed: which moves are refused, and why.

import type { Trade } from '../types';
import { pricePrecision } from './pips';
import { roundPrice } from './tradeDraft';

export type TradeLevels = Partial<Pick<Trade, 'entryPrice' | 'stopLoss' | 'takeProfit'>>;

const NAMES = { entryPrice: 'entry', stopLoss: 'stop', takeProfit: 'target' } as const;
const KEYS = Object.keys(NAMES) as (keyof TradeLevels)[];

/** Only the levels that differ from the trade's own. */
export function changedLevels(trade: Trade, levels: TradeLevels): TradeLevels {
  return Object.fromEntries(KEYS
    .filter(key => levels[key] !== undefined && levels[key] !== trade[key])
    .map(key => [key, levels[key]]));
}

/**
 * Why `changes` (from `changedLevels`) cannot be made, or null. An open trade's stop and target must not
 * be past the last price shown: the next minute would close it at that better price. A waiting order's
 * levels must stay in order, whatever the price. A level at the last price is not past it.
 */
export function levelMoveProblem(
  trade: Trade, changes: TradeLevels, lastPrice: number | undefined, symbol: string,
): string | null {
  const [moved] = KEYS.filter(key => changes[key] !== undefined);
  if (!moved) return null;
  const refused = (why: string) => `The ${NAMES[moved]} was not moved. ${why}`;
  // +1 when a greater price is in the trade's favour.
  const way = trade.direction === 'long' ? 1 : -1;
  const past = (level: number, other: number) => (other - level) * way;

  if (trade.status === 'pending') {
    const { entryPrice, stopLoss, takeProfit } = { ...trade, ...changes };
    const entryMoved = changes.entryPrice !== undefined;
    const [below, above] = trade.direction === 'long' ? ['below', 'above'] : ['above', 'below'];
    if ((entryMoved || changes.stopLoss !== undefined) && past(stopLoss, entryPrice) <= 0) {
      return refused(`A ${trade.direction} trade's stop stays ${below} its entry.`);
    }
    if ((entryMoved || changes.takeProfit !== undefined) && takeProfit && past(entryPrice, takeProfit) <= 0) {
      return refused(`A ${trade.direction} trade's target stays ${above} its entry.`);
    }
    return null;
  }

  if (changes.entryPrice !== undefined) return refused('The order has already filled.');
  if (lastPrice === undefined) return null;
  const last = roundPrice(lastPrice, symbol);
  const { stopLoss, takeProfit } = changes;
  if ((stopLoss !== undefined && past(roundPrice(stopLoss, symbol), last) < 0)
    || (takeProfit !== undefined && past(last, roundPrice(takeProfit, symbol)) < 0)) {
    return refused(`The last price, ${last.toFixed(pricePrecision(symbol))}, is already past it.`);
  }
  return null;
}
