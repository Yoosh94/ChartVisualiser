// A trade's entries as the charts and the side panel work with them: their stops, taking part of them off,
// and adding another.

import type { Trade, TradeDirection, TradePlacement } from '../types';
import { convertTrade, partsOf } from '../../server/tradeResults.mjs';
import { sizeProblem } from './lots';
import { openTrades } from './openTrades';
import { pricePrecision } from './pips';
import { roundPrice } from './tradeDraft';
import type { TradeLevels } from './tradeLevels';

export interface OpenEntry {
  /** Its place among the trade's entries, from 0. */
  index: number;
  time: number;
  price: number;
  open: number;
  /** The stop it has now. */
  stop: number;
}

/** The entries of a filled trade that still have something open, oldest first. */
export function openEntries(trade: Trade): OpenEntry[] {
  if (trade.status !== 'active') return [];
  return partsOf(convertTrade(trade)).entries.flatMap((e, index) =>
    (e.open > 0 ? [{ index, time: e.time, price: e.price, open: e.open, stop: e.liveStop }] : []));
}

export interface StopLevel {
  /** The entry it is the stop of. Missing when it is the whole trade's. */
  entry?: number;
  price: number;
}

/** The stops to show for an open trade or waiting order: one for each open entry, when there are several.
 *  A level being dragged is shown where it is now. */
export function stopLevels(trade: Trade, preview?: (TradeLevels & { uid: string; entry?: number }) | null): StopLevel[] {
  const dragged = preview?.uid === trade.uid ? preview : undefined;
  const entries = openEntries(trade);
  // The stop dragged can be that of an entry which has closed since: it is then drawn on no other.
  const draggedTo = (entry?: number) =>
    (dragged && (dragged.entry === undefined || dragged.entry === entry) ? dragged.stopLoss : undefined);
  if (entries.length < 2) return [{ price: draggedTo(entries[0]?.index) ?? trade.stopLoss }];
  return entries.map(e => ({ entry: e.index, price: draggedTo(e.index) ?? e.stop }));
}

/** The open trades that a new entry in this direction can add to. A waiting order cannot be added to. */
export function addCandidates(trades: Trade[], direction: TradeDirection): Trade[] {
  return openTrades(trades).filter(t => t.status === 'active' && t.direction === direction);
}

/** The draft as it is when it adds to this trade: its entry at the last price shown and as far from its
 *  stop as before, and its target the trade's. */
export function additionLevels(
  placement: TradePlacement, trade: Trade, lastPrice: number, symbol: string, fallbackTarget: number,
): Pick<TradePlacement, 'entryPrice' | 'stopLoss' | 'takeProfit'> {
  const way = trade.direction === 'long' ? 1 : -1;
  const entryPrice = roundPrice(lastPrice, symbol);
  const drawn = placement.entryPrice !== undefined && placement.stopLoss !== undefined
    ? Math.abs(placement.entryPrice - placement.stopLoss) : undefined;
  // Without a draft to go by, the trade's stop where it is on the losing side of the price.
  const distance = drawn ?? ((entryPrice - trade.stopLoss) * way > 0 ? Math.abs(entryPrice - trade.stopLoss) : entryPrice * 0.001);
  return {
    entryPrice,
    stopLoss: roundPrice(entryPrice - way * distance, symbol),
    takeProfit: trade.takeProfit ?? roundPrice(fallbackTarget, symbol),
  };
}

/** Why an entry at these levels cannot be added to the trade, or null. */
export function additionProblem(
  trade: Trade, levels: { entryPrice: number; stopLoss: number; takeProfit: number },
  lastPrice: number | undefined, symbol: string,
): string | null {
  const { entryPrice, stopLoss, takeProfit } = levels;
  const long = trade.direction === 'long';
  const way = long ? 1 : -1;
  const [below, above] = long ? ['below', 'above'] : ['above', 'below'];
  const refused = (why: string) => `Nothing was added. ${why}`;
  if (lastPrice === undefined) return refused('No price is shown yet.');
  const last = roundPrice(lastPrice, symbol);
  const shown = last.toFixed(pricePrecision(symbol));
  if ((entryPrice - stopLoss) * way <= 0) return refused(`Move the stop ${below} the entry: a ${trade.direction} trade stops out on that side.`);
  if ((last - roundPrice(stopLoss, symbol)) * way < 0) return refused(`The last price, ${shown}, is already past the stop. Move the stop ${below} it.`);
  if ((takeProfit - entryPrice) * way <= 0) {
    return refused(`The price is at or beyond the target. Set a new target ${above} ${entryPrice.toFixed(pricePrecision(symbol))} for the whole trade.`);
  }
  if (takeProfit !== trade.takeProfit && (roundPrice(takeProfit, symbol) - last) * way < 0) {
    return refused(`The last price, ${shown}, is already past the new target.`);
  }
  return null;
}

/**
 * Why `size` cannot be taken off the trade, from the entries named (all, when none is), or null. All that
 * is open of them can always be closed, whatever it adds up to.
 */
export function partialProblem(trade: Trade, size: number, entries?: number[]): string | null {
  const open = entries?.length
    ? openEntries(trade).filter(e => entries.includes(e.index)).reduce((sum, e) => sum + e.open, 0)
    : trade.currentSize;
  const where = entries?.length ? ' in the entries chosen' : '';
  if (size > open + 1e-9) return `Nothing was closed. ${open.toFixed(2)} lots is open${where}.`;
  const small = size < open - 0.001 || !(size > 0) ? sizeProblem(size) : null;
  return small && `Nothing was closed. ${small}`;
}
