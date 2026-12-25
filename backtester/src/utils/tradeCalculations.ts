import type { Trade, TradeLeg, Candle, PlaybookStats, TradeDirection, ChartBox } from '../types';
import { toZoneTime } from './timezone';

/** Maximum allowed RR value (cap for maxRR and potentialMaxRR) */
const MAX_RR_CAP = 20;

// ============================================================
// Time-based zone tag auto-detection
// ============================================================

/**
 * Session windows in UTC hours.
 *
 * Asia/Tokyo:  00:00–07:00 UTC  (09:00–16:00 JST — covers pre-market & cash)
 * London:      07:00–16:00 UTC  (08:00–17:00 BST / 07:00–16:00 GMT)
 * US (NY):     13:00–21:00 UTC  (09:00–17:00 EDT / 08:00–16:00 EST — wide to cover pre-market)
 *
 * Overlaps are intentional — a zone drawn at 14:00 UTC gets both London & US.
 */
const SESSION_WINDOWS: { tagId: string; startUTC: number; endUTC: number }[] = [
  { tagId: 'asia-session',   startUTC: 0,  endUTC: 7  },
  { tagId: 'london-session', startUTC: 7,  endUTC: 16 },
  { tagId: 'us-session',     startUTC: 13, endUTC: 21 },
];

/** Every tag ID detectTimeBasedZoneTags can auto-apply (sessions + AM/PM). These are kept on
 *  drawings for Strategy-Builder filtering but excluded from auto-generated labels. */
export const TIME_BASED_TAG_IDS: string[] = [...SESSION_WINDOWS.map(s => s.tagId), 'am-session', 'pm-session'];

/** Tags whose features were removed. Trades and drawings that carry them keep them, with their names
 *  and filters; new drawings are not offered them. */
export const RETIRED_TAG_IDS: string[] = ['gap-context', 'swept-liquidity'];

/**
 * Detect time-based zone tags (session + AM/PM) for a given unix timestamp.
 *
 * Sessions are determined from UTC hour.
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
  const tags: string[] = [];

  // UTC hour of the candle
  const utcDate = new Date(unixSeconds * 1000);
  const utcHour = utcDate.getUTCHours() + utcDate.getUTCMinutes() / 60;

  // Session detection (UTC-based)
  for (const session of SESSION_WINDOWS) {
    if (utcHour >= session.startUTC && utcHour < session.endUTC) {
      tags.push(session.tagId);
    }
  }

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
// Partial position helpers
// ============================================================

/**
 * Calculate size-weighted average price for a set of legs.
 */
export function weightedAveragePrice(legs: TradeLeg[]): number {
  if (legs.length === 0) return 0;
  const totalSize = legs.reduce((sum, leg) => sum + leg.size, 0);
  if (totalSize === 0) return 0;
  return legs.reduce((sum, leg) => sum + leg.price * leg.size, 0) / totalSize;
}

/**
 * Get all entry-type legs (initial entry + re-entries)
 */
export function getEntryLegs(trade: Trade): TradeLeg[] {
  return trade.legs.filter(l => l.type === 'entry' || l.type === 'reentry');
}

/**
 * Get all exit-type legs (partial exits + final exit)
 */
export function getExitLegs(trade: Trade): TradeLeg[] {
  return trade.legs.filter(l => l.type === 'partial_exit' || l.type === 'final_exit');
}

/**
 * Calculate the P&L for a single exit leg, relative to the weighted entry price
 * at the time the exit happens.
 */
export function calculateLegPnL(
  weightedEntry: number,
  exitPrice: number,
  size: number,
  direction: TradeDirection
): number {
  const perUnit = calculatePnL(weightedEntry, exitPrice, direction);
  return perUnit * size;
}

/**
 * Calculate R-multiple for a single exit leg.
 * R-multiple = (P&L per unit) / risk per unit, scaled by leg size.
 */
export function calculateLegRMultiple(
  weightedEntry: number,
  exitPrice: number,
  stopLoss: number,
  size: number,
  direction: TradeDirection
): number {
  const risk = calculateRisk(weightedEntry, stopLoss, direction);
  if (risk === 0) return 0;
  const pnlPerUnit = calculatePnL(weightedEntry, exitPrice, direction);
  return (pnlPerUnit / risk) * size;
}

/**
 * Recalculate total realized P&L and R-multiple from all closed legs.
 */
export function recalculateTradeTotals(trade: Trade): Pick<Trade, 'realizedPnl' | 'pnl' | 'rMultiple' | 'pnlPercent' | 'riskReward' | 'weightedEntryPrice' | 'weightedExitPrice'> {
  const entryLegs = getEntryLegs(trade);
  const exitLegs = getExitLegs(trade);

  const weightedEntryPrice = weightedAveragePrice(entryLegs);
  const weightedExitPrice = exitLegs.length > 0 ? weightedAveragePrice(exitLegs) : undefined;

  const realizedPnl = exitLegs.reduce((sum, leg) => sum + (leg.pnl || 0), 0);
  const totalRMultiple = exitLegs.reduce((sum, leg) => sum + (leg.rMultiple || 0), 0);

  const risk = calculateRisk(trade.entryPrice, effectiveRiskStop(trade), trade.direction);
  const riskReward = risk !== 0 ? Math.abs(realizedPnl / (risk * trade.initialSize)) : 0;
  const pnlPercent = weightedEntryPrice > 0 ? (realizedPnl / (weightedEntryPrice * trade.initialSize)) * 100 : 0;

  return {
    realizedPnl,
    pnl: realizedPnl,
    rMultiple: totalRMultiple,
    pnlPercent,
    riskReward,
    weightedEntryPrice,
    weightedExitPrice,
  };
}

/**
 * Create a partial exit leg and update the trade.
 * Returns the leg and the trade updates to apply.
 */
export function createPartialExit(
  trade: Trade,
  exitPrice: number,
  exitTime: number,
  size: number,
  comment?: string
): { leg: TradeLeg; tradeUpdates: Partial<Trade> } {
  if (size > trade.currentSize) {
    size = trade.currentSize; // Clamp to available
  }

  const entryLegs = getEntryLegs(trade);
  const wEntry = weightedAveragePrice(entryLegs);

  const legPnl = calculateLegPnL(wEntry, exitPrice, size, trade.direction);
  const legRMult = calculateLegRMultiple(wEntry, exitPrice, effectiveRiskStop(trade), size, trade.direction);

  const isFinalExit = (trade.currentSize - size) <= 0.001; // Float tolerance

  const leg: TradeLeg = {
    tradeId: trade.id!,
    type: isFinalExit ? 'final_exit' : 'partial_exit',
    time: exitTime,
    price: exitPrice,
    size,
    pnl: legPnl,
    rMultiple: legRMult,
    comment,
  };

  const newLegs = [...trade.legs, leg];
  const newCurrentSize = Math.max(0, trade.currentSize - size);

  // Build a temp trade to recalculate totals
  const tempTrade = { ...trade, legs: newLegs, currentSize: newCurrentSize };
  const totals = recalculateTradeTotals(tempTrade);

  const tradeUpdates: Partial<Trade> = {
    legs: newLegs,
    currentSize: newCurrentSize,
    ...totals,
    updatedAt: new Date(),
  };

  if (isFinalExit) {
    tradeUpdates.exitPrice = exitPrice;
    tradeUpdates.exitTime = exitTime;
    tradeUpdates.duration = exitTime - trade.entryTime;
    tradeUpdates.status = 'closed';
    tradeUpdates.closeReason = 'manual';
  }

  return { leg, tradeUpdates };
}

/**
 * Create a re-entry leg (add back to a partially closed position).
 */
export function createReentry(
  trade: Trade,
  entryPrice: number,
  entryTime: number,
  size: number,
  comment?: string
): { leg: TradeLeg; tradeUpdates: Partial<Trade> } {
  const leg: TradeLeg = {
    tradeId: trade.id!,
    type: 'reentry',
    time: entryTime,
    price: entryPrice,
    size,
    comment,
  };

  const newLegs = [...trade.legs, leg];
  const newCurrentSize = trade.currentSize + size;

  // Recalculate weighted entry
  const tempTrade = { ...trade, legs: newLegs, currentSize: newCurrentSize };
  const entryLegs = getEntryLegs(tempTrade);
  const weightedEntryPrice = weightedAveragePrice(entryLegs);

  const tradeUpdates: Partial<Trade> = {
    legs: newLegs,
    currentSize: newCurrentSize,
    weightedEntryPrice,
    updatedAt: new Date(),
  };

  return { leg, tradeUpdates };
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
  const wEntry = trade.weightedEntryPrice || trade.entryPrice;
  const risk = calculateRisk(wEntry, effectiveRiskStop(trade), trade.direction);
  if (risk === 0) return {};

  let maxFE = trade.maxFavorableExcursion || 0;
  let maxAE = trade.maxAdverseExcursion || 0;
  let maxRR = trade.maxRR || 0;

  if (trade.direction === 'long') {
    const favorable = candle.high - wEntry;
    const adverse = wEntry - candle.low;
    maxFE = Math.max(maxFE, favorable);
    maxAE = Math.max(maxAE, adverse);
  } else {
    const favorable = wEntry - candle.low;
    const adverse = candle.high - wEntry;
    maxFE = Math.max(maxFE, favorable);
    maxAE = Math.max(maxAE, adverse);
  }

  // Max RR = max favorable excursion / risk, weighted by current position size, capped at 20
  const currentMaxRR = Math.min((maxFE / risk) * trade.currentSize, MAX_RR_CAP);
  maxRR = Math.min(Math.max(maxRR, currentMaxRR), MAX_RR_CAP);

  // Calculate unrealized P&L based on last candle close
  const unrealizedPnl = calculatePnL(wEntry, candle.close, trade.direction) * trade.currentSize;

  return {
    maxFavorableExcursion: maxFE,
    maxAdverseExcursion: maxAE,
    maxRR,
    unrealizedPnl,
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
  tradeUpdates.closeReason = closeReason;
  tradeUpdates.status = 'closed';
  tradeUpdates.exitPrice = exitPrice;
  tradeUpdates.exitTime = exitTime;
  tradeUpdates.duration = exitTime - trade.entryTime;

  return tradeUpdates;
}

// ============================================================
// Playbook statistics
// ============================================================

/**
 * Calculate playbook statistics from a list of trades
 */
export function calculatePlaybookStats(
  playbookId: number,
  playbookName: string,
  trades: Trade[]
): PlaybookStats {
  const closedTrades = trades.filter(t => t.status === 'closed');

  if (closedTrades.length === 0) {
    return {
      playbookId,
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
    playbookId,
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
 * after it was closed. Scans candles from entry to the point where
 * the stop loss would have been hit (or end of available data).
 * Capped at MAX_RR_CAP (20).
 */
export function calculatePotentialMaxRR(
  trade: Trade,
  allCandles: Candle[]
): number {
  const riskStop = effectiveRiskStop(trade);
  const risk = calculateRisk(trade.entryPrice, riskStop, trade.direction);
  if (risk <= 0) return 0;

  // Get all candles from entry time onwards
  const relevantCandles = allCandles.filter(c => c.time >= trade.entryTime);
  if (relevantCandles.length === 0) return trade.maxRR || 0;

  let maxFE = 0;

  for (const candle of relevantCandles) {
    // Check if the ORIGINAL stop loss would have been hit — using the live
    // (possibly since-moved) stop here would make a trailed/breakeven stop
    // falsely "stop out" the retroactive scan on the very first candle.
    if (trade.direction === 'long') {
      if (candle.low <= riskStop) break; // Stopped out
      const favorable = candle.high - trade.entryPrice;
      maxFE = Math.max(maxFE, favorable);
    } else {
      if (candle.high >= riskStop) break; // Stopped out
      const favorable = trade.entryPrice - candle.low;
      maxFE = Math.max(maxFE, favorable);
    }
  }

  return Math.min(maxFE / risk, MAX_RR_CAP);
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
