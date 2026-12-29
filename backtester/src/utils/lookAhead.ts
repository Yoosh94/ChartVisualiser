// A look at the candles after the replay time, from the note asked for on an exit or a stop-out. It is
// only shown on the charts: the replay time stays, and no trade, order or saved record reads these candles.

import type { Candle, Trade } from '../types';
import { convertTrade, partsOf } from '../../server/tradeResults.mjs';
import { candleEnd, countEnded } from './replay';
import type { NotePrompt, PromptKind } from './tradeNotes';

/** How many more candles each look shows. */
export const LOOK_CANDLES = 5;

export interface Look {
  /** The note it was opened from. It ends with that note, however the note goes. */
  promptId: number;
  /** The charts show prices up to here. */
  until: number;
}

export const canLookFrom = (kind: PromptKind): boolean => kind === 'exit' || kind === 'stopOut';

/** How far the charts look now, or null. Only for the note being asked for. */
export function lookUntilOf({ look, notePrompts }: { look: Look | null; notePrompts: NotePrompt[] }): number | null {
  return look && notePrompts[0]?.id === look.promptId ? look.until : null;
}

/**
 * Where `count` more candles end after `from`, after finishing the one that is unfinished there.
 * `candleStart` cuts the candles, and minutes that `isShown` rejects are on no chart. Only minutes
 * before `bound` are read. `complete` is false while later minutes could still belong to these candles.
 */
export function lookEnd(
  candles: Candle[],
  from: number,
  count: number,
  candleStart: (time: number) => number,
  isShown: (candle: Candle) => boolean,
  bound = Infinity,
): { until: number; complete: boolean } {
  let i = countEnded(candles, from);
  let last = i - 1;
  while (last >= 0 && !isShown(candles[last])) last--;
  let current = last >= 0 ? candleStart(candles[last].time) : null;
  let seen = 0;
  let until = from;
  for (; i < candles.length && candles[i].time < bound; i++) {
    if (!isShown(candles[i])) continue;
    const start = candleStart(candles[i].time);
    if (start !== current) {
      if (seen === count) return { until, complete: true };
      seen++;
      current = start;
    }
    until = candleEnd(candles[i]);
  }
  return { until, complete: false };
}

const utcYear = (time: number) => new Date(time * 1000).getUTCFullYear();

/** Whether there is a price after `from`, in memory or in a year of `years` not yet loaded. */
export function hasLaterPrices(
  candles: Candle[],
  from: number,
  isShown: (candle: Candle) => boolean,
  years: number[] = [],
  loaded: Record<number, unknown> = {},
): boolean {
  for (let i = countEnded(candles, from); i < candles.length; i++) {
    if (isShown(candles[i])) return true;
  }
  return years.some(year => year > utcYear(from - 60) && !loaded[year]);
}

/** The entry, stops and target of a trade, closed or not. Several stops carry their entry's number. */
export function lookLevels(trade: Trade): { entry: number; stops: { price: number; entry?: number }[]; target?: number } {
  const entries = partsOf(convertTrade(trade)).entries;
  const stops = entries.map((e, index) => ({ price: e.liveStop, entry: index }));
  const same = stops.every(s => s.price === stops[0].price);
  return {
    entry: trade.entryPrice,
    stops: stops.length === 0 ? [{ price: trade.stopLoss }] : same ? [{ price: stops[0].price }] : stops,
    target: trade.takeProfit,
  };
}
