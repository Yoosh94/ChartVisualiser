import type { Trade, TradeAction, TradeLeg, Candle, PlaybookStats, TradeDirection, ChartBox } from '../types';
import { MAX_RR_CAP, convertTrade, partsOf, riskOfEntry, withResults } from '../../server/tradeResults.mjs';
import { SESSIONS, sessionsAt } from './sessions';
import { toZoneTime } from './timezone';

// ============================================================
// Time-based zone tag auto-detection
// ============================================================

/** Every tag ID detectTimeBasedZoneTags can auto-apply (sessions + AM/PM). These are kept on
 *  drawings for Strategy-Builder filtering but excluded from auto-generated labels. */
export const TIME_BASED_TAG_IDS: string[] = [...SESSIONS.map(s => s.tagId), 'am-session', 'pm-session'];

/** Tags whose features were removed. Trades and drawings that carry them keep them, with their names
 *  and filters; new drawings are not offered them. */
export const RETIRED_TAG_IDS: string[] = ['gap-context', 'swept-liquidity'];

/**
 * Detect time-based zone tags (session + AM/PM) for a given unix timestamp.
 *
 * Sessions use their own local hours (sessions.ts).
 * AM/PM is determined from the **display timezone** so it matches what
 * the user sees on the chart.
 *
 * @param unixSeconds  The start time of the zone (leftmost edge)
 * @param ianaZone  Display timezone, e.g. 'Australia/Sydney'
 * @returns Array of tag IDs to auto-apply (e.g. ['asia-session', 'am-session'])
 */
export function detectTimeBasedZoneTags(
  unixSeconds: number,
  ianaZone: string,
): string[] {
  const tags = sessionsAt(unixSeconds).map(s => s.tagId);

  // AM/PM in display timezone
  const displayHour = new Date(toZoneTime(unixSeconds, ianaZone) * 1000).getUTCHours();
  tags.push(displayHour < 12 ? 'am-session' : 'pm-session');

  return tags;
}

// ============================================================
// Core calculations
// ============================================================

/**
 * Calculate risk per unit (distance from entry to stop loss) in points.
 * Always positive — represents the magnitude of risk.
 */
export function calculateRisk(entryPrice: number, stopLoss: number, direction: TradeDirection): number {
  return direction === 'long'
    ? entryPrice - stopLoss
    : stopLoss - entryPrice;
}

/** The stop to use for risk/R-multiple/MFE-MAE math — the ORIGINAL stop frozen at trade creation,
 *  not the live (possibly since-moved) `stopLoss`. Moving a stop for risk management (e.g. to
 *  breakeven) must not retroactively change what "1R" means for a trade already in progress. */
export function effectiveRiskStop(trade: Trade): number {
  return trade.initialStopLoss ?? trade.stopLoss;
}

/**
 * Calculate take profit price given entry, stop loss, and desired R:R
 */
export function calculateTakeProfit(
  entryPrice: number,
  stopLoss: number,
  direction: TradeDirection,
  rrRatio: number
): number {
  const risk = calculateRisk(entryPrice, stopLoss, direction);
  return direction === 'long'
    ? entryPrice + risk * rrRatio
    : entryPrice - risk * rrRatio;
}

/**
 * Calculate P&L in points for a given entry → exit move
 */
export function calculatePnL(
  entryPrice: number,
  exitPrice: number,
  direction: TradeDirection
): number {
  return direction === 'long'
    ? exitPrice - entryPrice
    : entryPrice - exitPrice;
}

// ============================================================
// Actions on a trade. Each is added to its list, and the results follow from the list.
// ============================================================

/** A trade from before lists of actions gets one first. */
function withAction(trade: Trade, action: TradeAction): Trade {
  const base = convertTrade(trade);
  return withResults({ ...base, actions: [...base.actions!, action] });
}

const note = (comment?: string) => (comment === undefined ? {} : { comment });

/** A new trade: an order waiting at its price, or with `filled` one that has filled there. */
export function placeTrade(
  trade: Trade, placedAt: number, filled: boolean, sizing?: { risk: number; chosenRisk: number; riskAmount: number },
): Trade {
  const { entryPrice: price, initialSize: size, stopLoss: stop, takeProfit: target } = trade;
  const { risk, chosenRisk, riskAmount } = sizing ?? {};
  const placed = withAction({ ...trade, actions: [] }, {
    type: 'placed', time: placedAt, price, size, stop, target, ...(sizing && { risk, chosenRisk, riskAmount }),
  });
  return filled ? fillOrder(placed, trade.entryTime) : placed;
}

/** The stop an entry at this price is measured by: the trade's, or its first one where that one is no
 *  longer on the losing side of the price. */
function entryStop(trade: Trade, price: number): number {
  return calculateRisk(price, trade.stopLoss, trade.direction) > 0 ? trade.stopLoss : effectiveRiskStop(trade);
}

/** The order fills at its price, with the R its size was last worked out to risk. */
export function fillOrder(trade: Trade, time: number): Trade {
  // The last action that sized the order: placing it, or a move of its entry or stop.
  const sized = trade.actions?.findLast(a => a.type !== 'filled' && a.type !== 'added' && a.risk !== undefined);
  return withAction(trade, {
    type: 'filled', time, price: trade.entryPrice, size: trade.initialSize, stop: entryStop(trade, trade.entryPrice),
    risk: sized?.risk ?? 1,
  });
}

export function cancelOrder(trade: Trade, time: number): Trade {
  return withAction(trade, { type: 'cancelled', time });
}

/**
 * Move the stop or target, or a waiting order's entry. Returns the trade itself when nothing changes.
 * `resize` is the new size of a waiting order whose entry or stop moves.
 */
export function moveLevels(
  trade: Trade, levels: { entryPrice?: number; stopLoss?: number; takeProfit?: number }, time: number,
  resize?: { size: number; risk: number },
): Trade {
  let moved = trade;
  const sizes = resize && { initialSize: resize.size, currentSize: resize.size };
  const entry = levels.entryPrice;
  // A filled order's entry is where it filled.
  if (entry !== undefined && entry !== moved.entryPrice && moved.status === 'pending') {
    moved = {
      ...withAction(moved, { type: 'entryMoved', time, price: entry, ...resize }),
      entryPrice: entry,
      weightedEntryPrice: entry,
      ...sizes,
    };
  }
  if (levels.stopLoss !== undefined && levels.stopLoss !== moved.stopLoss) {
    moved = {
      ...withAction(moved, { type: 'stopMoved', time, price: levels.stopLoss, ...resize }),
      stopLoss: levels.stopLoss,
      ...sizes,
    };
  }
  if (levels.takeProfit !== undefined && levels.takeProfit !== moved.takeProfit) {
    moved = { ...withAction(moved, { type: 'targetMoved', time, price: levels.takeProfit }), takeProfit: levels.takeProfit };
  }
  return moved;
}

/** Close part of the open size, or all of it. Returns the leg and the trade updates to apply. */
export function createPartialExit(
  trade: Trade,
  exitPrice: number,
  exitTime: number,
  size: number,
  comment?: string
): { leg: TradeLeg; tradeUpdates: Partial<Trade> } {
  const isFinalExit = (trade.currentSize - size) <= 0.001; // Float tolerance
  if (isFinalExit) size = trade.currentSize;
  const updated = withAction(trade, {
    type: isFinalExit ? 'closed' : 'partlyClosed', time: exitTime, price: exitPrice, size, ...note(comment),
  });
  const tradeUpdates: Partial<Trade> = { ...updated, updatedAt: new Date() };
  if (isFinalExit) tradeUpdates.closeReason = 'manual';
  return { leg: updated.legs[updated.legs.length - 1], tradeUpdates };
}

/** Add to an open trade. */
export function createReentry(
  trade: Trade,
  entryPrice: number,
  entryTime: number,
  size: number,
  comment?: string
): { leg: TradeLeg; tradeUpdates: Partial<Trade> } {
  const base = convertTrade(trade);
  const stop = entryStop(base, entryPrice);
  const updated = withAction(base, {
    type: 'added', time: entryTime, price: entryPrice, size, stop,
    risk: riskOfEntry(base, entryPrice, stop, size), ...note(comment),
  });
  return { leg: updated.legs[updated.legs.length - 1], tradeUpdates: { ...updated, updatedAt: new Date() } };
}

// ============================================================
// Excursion tracking (works with partial positions)
// ============================================================

/**
 * Track max favorable/adverse excursion and max RR during a trade
 * as candles are progressively revealed. Uses weighted entry price.
 */
export function updateTradeExcursions(
  trade: Trade,
  candle: Candle
): Partial<Trade> {
  if (calculateRisk(trade.entryPrice, effectiveRiskStop(trade), trade.direction) === 0) return {};
  const base = convertTrade(trade);
  const wEntry = base.weightedEntryPrice || base.entryPrice;
  const long = base.direction === 'long';

  const maxFE = Math.max(base.maxFavorableExcursion || 0, long ? candle.high - wEntry : wEntry - candle.low);
  const maxAE = Math.max(base.maxAdverseExcursion || 0, long ? wEntry - candle.low : candle.high - wEntry);

  // Each entry keeps its own best price, for as long as some of it is open.
  const stillOpen = partsOf(base).entries.map(e => e.open > 0);
  let entry = 0;
  let improved = false;
  const actions = base.actions!.map(action => {
    if (action.type !== 'filled' && action.type !== 'added') return action;
    if (!stillOpen[entry++]) return action;
    const best = long ? Math.max(action.best ?? action.price!, candle.high) : Math.min(action.best ?? action.price!, candle.low);
    if (best === action.best) return action;
    improved = true;
    return { ...action, best };
  });

  return {
    maxFavorableExcursion: maxFE,
    maxAdverseExcursion: maxAE,
    ...(improved ? { actions } : {}),
    maxRR: improved ? withResults({ ...base, actions }).maxRR : base.maxRR,
    // Calculate unrealized P&L based on last candle close
    unrealizedPnl: calculatePnL(wEntry, candle.close, trade.direction) * trade.currentSize,
  };
}

/**
 * Check if a candle triggers stop loss or take profit.
 * For partial positions, SL closes the entire remaining position.
 * TP closes the entire remaining position.
 */
export function checkTradeHit(
  trade: Trade,
  candle: Candle
): 'stop_loss' | 'take_profit' | null {
  if (trade.currentSize <= 0) return null;

  if (trade.direction === 'long') {
    if (candle.low <= trade.stopLoss) return 'stop_loss';
    if (trade.takeProfit && candle.high >= trade.takeProfit) return 'take_profit';
  } else {
    if (candle.high >= trade.stopLoss) return 'stop_loss';
    if (trade.takeProfit && candle.low <= trade.takeProfit) return 'take_profit';
  }
  return null;
}

/**
 * Close the entire remaining position (used for SL/TP hits or full manual close).
 */
export function closeTrade(
  trade: Trade,
  exitPrice: number,
  exitTime: number,
  closeReason: Trade['closeReason']
): Partial<Trade> {
  // Create a final exit leg for the remaining size
  const { tradeUpdates } = createPartialExit(
    trade, exitPrice, exitTime, trade.currentSize
  );

  // Override close reason (createPartialExit defaults to 'manual')
  return { ...tradeUpdates, closeReason };
}

// ============================================================
// Playbook statistics
// ============================================================

/**
 * Calculate playbook statistics from a list of trades
 */
export function calculatePlaybookStats(
  playbookUid: string,
  playbookName: string,
  trades: Trade[]
): PlaybookStats {
  const closedTrades = trades.filter(t => t.status === 'closed');

  if (closedTrades.length === 0) {
    return {
      playbookUid,
      playbookName,
      totalTrades: 0,
      wins: 0,
      losses: 0,
      breakeven: 0,
      winRate: 0,
      avgWin: 0,
      avgLoss: 0,
      avgRR: 0,
      maxRR: 0,
      avgMaxRR: 0,
      profitFactor: 0,
      expectancy: 0,
      avgDuration: 0,
      largestWin: 0,
      largestLoss: 0,
      consecutiveWins: 0,
      consecutiveLosses: 0,
      totalPnl: 0,
      tagBreakdown: {},
      maxRRDistribution: [],
      avgPotentialMaxRR: 0,
    };
  }

  const wins = closedTrades.filter(t => (t.pnl || 0) > 0);
  const losses = closedTrades.filter(t => (t.pnl || 0) < 0);
  const breakeven = closedTrades.filter(t => (t.pnl || 0) === 0);

  const totalWinPnl = wins.reduce((sum, t) => sum + (t.pnl || 0), 0);
  const totalLossPnl = Math.abs(losses.reduce((sum, t) => sum + (t.pnl || 0), 0));
  const totalPnl = closedTrades.reduce((sum, t) => sum + (t.pnl || 0), 0);

  // Consecutive wins/losses
  let maxConsecWins = 0, maxConsecLosses = 0;
  let currentWins = 0, currentLosses = 0;
  for (const t of closedTrades) {
    if ((t.pnl || 0) > 0) {
      currentWins++;
      currentLosses = 0;
      maxConsecWins = Math.max(maxConsecWins, currentWins);
    } else if ((t.pnl || 0) < 0) {
      currentLosses++;
      currentWins = 0;
      maxConsecLosses = Math.max(maxConsecLosses, currentLosses);
    } else {
      currentWins = 0;
      currentLosses = 0;
    }
  }

  const avgRMultiple = closedTrades.reduce((sum, t) => sum + (t.rMultiple || 0), 0) / closedTrades.length;
  const allMaxRR = closedTrades.map(t => t.maxRR || 0);

  // Build tag breakdown: { tagType: { tagId: { count, winRate, avgRR } } }
  // Aggregate across all tag types: patterns, entryZone, exitZone, interaction
  const tagBreakdown: Record<string, Record<string, { count: number; winRate: number; avgRR: number }>> = {};

  const tagGroups: { key: string; extract: (t: Trade) => string[] }[] = [
    { key: 'pattern', extract: (t) => t.metadata?.patternTags || [] },
    { key: 'entryZone', extract: (t) => t.metadata?.entryZoneTags || [] },
    { key: 'exitZone', extract: (t) => t.metadata?.exitZoneTags || [] },
    { key: 'interaction', extract: (t) => t.metadata?.interactionTags || [] },
  ];

  for (const group of tagGroups) {
    tagBreakdown[group.key] = {};
    for (const t of closedTrades) {
      const tags = group.extract(t);
      for (const tagId of tags) {
        if (!tagBreakdown[group.key][tagId]) {
          tagBreakdown[group.key][tagId] = { count: 0, winRate: 0, avgRR: 0 };
        }
        tagBreakdown[group.key][tagId].count++;
      }
    }
    // Second pass: calculate winRate and avgRR
    for (const tagId of Object.keys(tagBreakdown[group.key])) {
      const bucket = tagBreakdown[group.key][tagId];
      const bucketTrades = closedTrades.filter(t => group.extract(t).includes(tagId));
      const bucketWins = bucketTrades.filter(t => (t.pnl || 0) > 0);
      bucket.winRate = bucket.count > 0 ? (bucketWins.length / bucket.count) * 100 : 0;
      bucket.avgRR = bucket.count > 0
        ? bucketTrades.reduce((sum, t) => sum + (t.riskReward || 0), 0) / bucket.count
        : 0;
    }
  }

  return {
    playbookUid,
    playbookName,
    totalTrades: closedTrades.length,
    wins: wins.length,
    losses: losses.length,
    breakeven: breakeven.length,
    winRate: (wins.length / closedTrades.length) * 100,
    avgWin: wins.length > 0 ? totalWinPnl / wins.length : 0,
    avgLoss: losses.length > 0 ? totalLossPnl / losses.length : 0,
    avgRR: closedTrades.reduce((sum, t) => sum + (t.riskReward || 0), 0) / closedTrades.length,
    maxRR: Math.max(...allMaxRR, 0),
    avgMaxRR: allMaxRR.reduce((a, b) => a + b, 0) / allMaxRR.length,
    profitFactor: totalLossPnl > 0 ? totalWinPnl / totalLossPnl : totalWinPnl > 0 ? Infinity : 0,
    expectancy: avgRMultiple,
    avgDuration: closedTrades.reduce((sum, t) => sum + (t.duration || 0), 0) / closedTrades.length,
    largestWin: wins.length > 0 ? Math.max(...wins.map(t => t.pnl || 0)) : 0,
    largestLoss: losses.length > 0 ? Math.min(...losses.map(t => t.pnl || 0)) : 0,
    consecutiveWins: maxConsecWins,
    consecutiveLosses: maxConsecLosses,
    totalPnl,
    tagBreakdown,
    maxRRDistribution: buildMaxRRDistribution(closedTrades),
    avgPotentialMaxRR: closedTrades.reduce((sum, t) => sum + (t.potentialMaxRR || t.maxRR || 0), 0) / closedTrades.length,
  };
}

// ============================================================
// Max RR Distribution
// ============================================================

/**
 * Build a histogram of max RR values (potential or actual).
 * Buckets: 0-1R, 1-2R, 2-3R, ... up to 19-20R, 20R+
 */
function buildMaxRRDistribution(trades: Trade[]): { bucket: string; count: number }[] {
  const buckets = new Map<string, number>();
  for (let i = 0; i < MAX_RR_CAP; i++) {
    buckets.set(`${i}-${i + 1}R`, 0);
  }
  buckets.set(`${MAX_RR_CAP}R+`, 0);

  for (const t of trades) {
    const rr = t.potentialMaxRR ?? t.maxRR ?? 0;
    if (rr >= MAX_RR_CAP) {
      buckets.set(`${MAX_RR_CAP}R+`, (buckets.get(`${MAX_RR_CAP}R+`) || 0) + 1);
    } else {
      const bucketIdx = Math.floor(rr);
      const key = `${bucketIdx}-${bucketIdx + 1}R`;
      buckets.set(key, (buckets.get(key) || 0) + 1);
    }
  }

  return Array.from(buckets.entries()).map(([bucket, count]) => ({ bucket, count }));
}

// ============================================================
// Post-close Max RR calculation
// ============================================================

/**
 * Calculate the potential max RR a trade could have achieved if held
 * after it was closed. Each entry is scanned from where it filled to where
 * its own first stop would have been hit (or the end of the data), and weighs
 * as much as the R it risks. Capped at MAX_RR_CAP (20).
 */
export function calculatePotentialMaxRR(
  trade: Trade,
  allCandles: Candle[]
): number {
  const long = trade.direction === 'long';
  const { entries } = partsOf(convertTrade(trade));
  let total = 0;
  let scanned = false;

  for (const entry of entries) {
    // The stop the entry filled with — a stop moved since would falsely stop the scan out on the first candle.
    const riskStop = calculateRisk(entry.price, entry.stop, trade.direction) > 0 ? entry.stop : entries[0].stop;
    let maxFE = 0;
    for (const candle of allCandles) {
      if (candle.time < entry.time) continue;
      scanned = true;
      if (long ? candle.low <= riskStop : candle.high >= riskStop) break; // Stopped out
      maxFE = Math.max(maxFE, long ? candle.high - entry.price : entry.price - candle.low);
    }
    total += maxFE * entry.size * entry.rPerPoint;
  }

  return scanned ? Math.max(0, Math.min(total, MAX_RR_CAP)) : trade.maxRR || 0;
}

// ============================================================
// Zone tag auto-detection
// ============================================================

/**
 * Find which zone tags apply to a given price/time point.
 * Checks which boxes contain the point and returns their combined zone tags.
 */
export function detectZoneTags(
  price: number,
  time: number,
  boxes: ChartBox[]
): string[] {
  const tags = new Set<string>();

  for (const box of boxes) {
    const minPrice = Math.min(box.startPrice, box.endPrice);
    const maxPrice = Math.max(box.startPrice, box.endPrice);
    const minTime = Math.min(box.startTime, box.endTime);
    const maxTime = Math.max(box.startTime, box.endTime);

    // Check if the price/time point falls within this box
    if (price >= minPrice && price <= maxPrice && time >= minTime && time <= maxTime) {
      for (const tag of (box.zoneTags || [])) {
        tags.add(tag);
      }
    }
  }

  return Array.from(tags);
}

// ============================================================
// Strategy filtering
// ============================================================

/**
 * Filter trades by selected tags. A trade matches if it has ALL of the
 * selected tags (AND logic within each tag type, OR logic between types).
 */
export function filterTradesByTags(
  trades: Trade[],
  selectedTags: {
    patternTags?: string[];
    entryZoneTags?: string[];
    exitZoneTags?: string[];
    interactionTags?: string[];
  }
): Trade[] {
  return trades.filter(t => {
    const meta = t.metadata;
    if (!meta) {
      // If no metadata, only match if no tags are selected
      return !selectedTags.patternTags?.length
        && !selectedTags.entryZoneTags?.length
        && !selectedTags.exitZoneTags?.length
        && !selectedTags.interactionTags?.length;
    }

    // Each selected tag must be present in the trade's corresponding tag list
    if (selectedTags.patternTags?.length) {
      if (!selectedTags.patternTags.every(t => meta.patternTags.includes(t))) return false;
    }
    if (selectedTags.entryZoneTags?.length) {
      if (!selectedTags.entryZoneTags.every(t => meta.entryZoneTags.includes(t))) return false;
    }
    if (selectedTags.exitZoneTags?.length) {
      if (!selectedTags.exitZoneTags.every(t => meta.exitZoneTags.includes(t))) return false;
    }
    if (selectedTags.interactionTags?.length) {
      if (!selectedTags.interactionTags.every(t => meta.interactionTags.includes(t))) return false;
    }

    return true;
  });
}

// ============================================================
// EMA calculation
// ============================================================

/**
 * Calculate Exponential Moving Average from candle close prices.
 * Returns an array of { time, value } pairs starting from the (period-1)th candle.
 */
export function calculateEMA(
  candles: Candle[],
  period: number,
): { time: number; value: number }[] {
  if (candles.length < period || period <= 0) return [];

  const multiplier = 2 / (period + 1);

  // Seed with SMA for the first period
  let ema = 0;
  for (let i = 0; i < period; i++) {
    ema += candles[i].close;
  }
  ema /= period;

  const result: { time: number; value: number }[] = [
    { time: candles[period - 1].time, value: ema },
  ];

  for (let i = period; i < candles.length; i++) {
    ema = (candles[i].close - ema) * multiplier + ema;
    result.push({ time: candles[i].time, value: ema });
  }

  return result;
}
