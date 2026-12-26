// What may be shown of a backtest's trades at its replay time. Replay can go back to before a trade
// closed or began, and nothing that happened after the replay time may show then. The stored trade is
// never changed here.

import type { Candle, Trade } from '../types';
import { countEnded } from './replay';
import { lowerBoundByTime } from './reveal';
import { fromZoneTime, toZoneTime } from './timezone';
import { calculatePotentialMaxRR } from './tradeCalculations';
import { withResults } from '../../server/tradeResults.mjs';

const DAY = 86400;
/** Screenshots saved before they recorded their own end ran this many one-minute candles past the exit. */
const OLD_SHOT_CANDLES_AFTER = 240;

/** Whether replay has passed the one-minute candle that starts at `time`. */
export const hasHappened = (time: number, replayTime: number) => time + 60 <= replayTime;

/** The end of the day, in the chart's time zone, that a trade closed on. Potential Max RR stops there. */
function closingDayEnd(exitTime: number, ianaZone: string): number {
  const day = Math.floor(toZoneTime(exitTime, ianaZone) / DAY);
  return fromZoneTime((day + 1) * DAY, ianaZone);
}

/** The most a closed trade could have made, from the prices up to the replay time. */
export function potentialMaxRRAt(trade: Trade, candles: Candle[], replayTime: number, ianaZone: string): number {
  const end = Math.min(countEnded(candles, replayTime), lowerBoundByTime(candles, closingDayEnd(trade.exitTime!, ianaZone)));
  return calculatePotentialMaxRR(trade, candles.slice(lowerBoundByTime(candles, trade.entryTime), end));
}

const utcYear = (time: number) => new Date(time * 1000).getUTCFullYear();

/**
 * Years load one at a time, so a trade's own prices may not be in memory. The entry time need not have a
 * candle: it can be the start of a longer one.
 */
function hasPricesOf(trade: Trade, candles: Candle[]): boolean {
  for (let year = utcYear(trade.entryTime); year <= utcYear(trade.exitTime!); year++) {
    const first = candles[lowerBoundByTime(candles, Date.UTC(year, 0, 1) / 1000)];
    if (!first || utcYear(first.time) !== year) return false;
  }
  return true;
}

/**
 * The closed trades whose Potential Max RR rose as replay moved from `from` to `to`, with the new value.
 * It never falls, so going back and forward again changes nothing.
 */
export function raisedPotentialMaxRR(trades: Trade[], candles: Candle[], from: number, to: number, ianaZone: string): Trade[] {
  return trades.flatMap((trade) => {
    const { status, exitTime } = trade;
    // The first two tests are cheap ones that rule out nearly every trade before the time zone is needed.
    if (status !== 'closed' || exitTime === undefined || exitTime + 2 * DAY <= from || !hasHappened(exitTime, to)) return [];
    if (closingDayEnd(exitTime, ianaZone) <= from || !hasPricesOf(trade, candles)) return [];
    const potentialMaxRR = potentialMaxRRAt(trade, candles, to, ianaZone);
    if (potentialMaxRR <= (trade.potentialMaxRR ?? 0)) return [];
    return [{ ...trade, potentialMaxRR, updatedAt: new Date() }];
  });
}

/** A trade with only the actions replay has reached, and the stop, target and results they give. */
function rewound(trade: Trade, replayTime: number): Trade {
  const actions = (trade.actions ?? [])
    .filter(action => hasHappened(action.time, replayTime))
    .map(action => {
      const known = { ...action };
      delete known.best;   // it can come from a later minute
      return known;
    });
  const placed = actions.find(a => a.type === 'placed');
  const moved = (type: 'entryMoved' | 'stopMoved' | 'targetMoved') => actions.filter(a => a.type === type).at(-1)?.price;
  // A waiting order has the size it had then. A filled trade's sizes follow from its entries.
  const size = actions.findLast(a => (a.type === 'placed' || a.type === 'entryMoved' || a.type === 'stopMoved') && a.size !== undefined)?.size;
  // A filled trade's entry is its fill's, which the results below give.
  const entryPrice = moved('entryMoved') ?? placed?.price ?? trade.entryPrice;
  const view = withResults({
    ...trade,
    ...(size !== undefined && { initialSize: size, currentSize: size }),
    actions,
    entryPrice,
    stopLoss: moved('stopMoved') ?? placed?.stop ?? trade.initialStopLoss ?? trade.stopLoss,
    takeProfit: moved('targetMoved') ?? (placed ? placed.target : trade.takeProfit),
    closeReason: undefined,
    maxRR: undefined,
    potentialMaxRR: undefined,
    maxFavorableExcursion: undefined,
    maxAdverseExcursion: undefined,
    unrealizedPnl: undefined,
    metadata: trade.metadata && { ...trade.metadata, exitZoneTags: [] },
  });
  // It has no result yet, even where part of it was closed by then.
  return { ...view, pnl: undefined, pnlPercent: undefined, riskReward: undefined, rMultiple: undefined, weightedExitPrice: undefined };
}

/**
 * A trade that closed in the minute it filled, as it was when it filled: open, with nothing that says it
 * closed or how it went. For while its entry note is asked for.
 */
export function asFilled(trade: Trade): Trade {
  const actions = trade.actions!.slice(0, trade.actions!.findIndex(a => a.type === 'filled') + 1).map(action => {
    const known = { ...action };
    delete known.best;
    return known;
  });
  return {
    ...withResults({
      ...trade, actions, closeReason: undefined, maxRR: 0, potentialMaxRR: undefined, hasScreenshots: false,
      maxFavorableExcursion: 0, maxAdverseExcursion: 0, unrealizedPnl: 0,
      metadata: trade.metadata && { ...trade.metadata, exitZoneTags: [] },
    }),
  };
}

/**
 * A trade as it was at the replay time: null before its entry (a cancelled order: before it was placed),
 * and before its exit an open trade without anything done later or any result. Returns the trade itself
 * when nothing has to be left out.
 */
export function tradeAsOf(trade: Trade, replayTime: number): Trade | null {
  if (trade.status === 'pending') return trade;
  if (trade.status === 'cancelled') {
    const at = (type: 'placed' | 'cancelled') => trade.actions?.find(a => a.type === type)?.time;
    const [placedAt, cancelledAt] = [at('placed'), at('cancelled')];
    if (placedAt === undefined || cancelledAt === undefined || hasHappened(cancelledAt, replayTime)) return trade;
    return hasHappened(placedAt, replayTime) ? rewound(trade, replayTime) : null;
  }
  if (!hasHappened(trade.entryTime, replayTime)) return null;
  if (trade.status !== 'closed' || trade.exitTime === undefined || hasHappened(trade.exitTime, replayTime)) return trade;
  return rewound(trade, replayTime);
}

/** The trades of the open backtest as its list may show them at the replay time. */
export function tradesAsOf(trades: Trade[], candles: Candle[], replayTime: number, ianaZone: string): Trade[] {
  return trades.flatMap((trade) => {
    const shown = tradeAsOf(trade, replayTime);
    if (!shown) return [];
    // The first test is a cheap one that rules out nearly every trade before the time zone is needed.
    if (shown.status !== 'closed' || shown.exitTime === undefined || replayTime >= shown.exitTime + 2 * DAY
      || replayTime >= closingDayEnd(shown.exitTime, ianaZone)) return [shown];
    // The stored value can come from further than replay is now.
    const potentialMaxRR = hasPricesOf(shown, candles) ? potentialMaxRRAt(shown, candles, replayTime, ianaZone) : undefined;
    return [potentialMaxRR === shown.potentialMaxRR ? shown : { ...shown, potentialMaxRR }];
  });
}

/**
 * The replay time from which a trade's screenshots may show: the end of the last price they draw. Older
 * ones do not record it, and are taken to end at the later of one day after the exit and the 240th
 * one-minute candle after it. `lastYear` is the last year the instrument has prices for.
 */
export function screenshotsEnd(
  shots: { endTime?: number; exitTime?: number },
  exitTime: number | undefined,
  candles: Candle[],
  lastYear?: number,
): number {
  if (shots.endTime !== undefined) return shots.endTime;
  const exit = shots.exitTime ?? exitTime;
  if (exit === undefined) return Infinity;   // nothing says how far they go
  const final = candles[candles.length - 1];
  const reachesEnd = final !== undefined && lastYear !== undefined && utcYear(final.time) >= lastYear;
  let last = candles[lowerBoundByTime(candles, exit) + OLD_SHOT_CANDLES_AFTER];
  if (!last) {
    // Prices not loaded yet can hold the 240th candle. Without any, the screenshot stops where prices do.
    if (!final || (lastYear !== undefined && !reachesEnd)) return Infinity;
    last = final;
  }
  const end = Math.max(exit + DAY, last.time + 60);
  // No screenshot draws past the instrument's last price, and replay can get no further.
  return reachesEnd ? Math.min(end, final.time + 60) : end;
}
